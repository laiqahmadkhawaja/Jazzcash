<?php
/**
 * Raseed Khata — Offline-First JSON API
 */
header('Content-Type: application/json; charset=utf-8');
header('Access-Control-Allow-Origin: *');
header('Access-Control-Allow-Methods: GET, POST, OPTIONS');
header('Access-Control-Allow-Headers: Content-Type');
if (($_SERVER['REQUEST_METHOD'] ?? '') === 'OPTIONS') {
    http_response_code(204);
    exit;
}
require_once __DIR__ . '/config/db.php';

$pdo = get_db();
$action = $_GET['action'] ?? $_POST['action'] ?? 'bootstrap';

function json_out(array $data, int $code = 200): void
{
    http_response_code($code);
    echo json_encode($data, JSON_UNESCAPED_UNICODE);
    exit;
}

function require_wallet_balance(PDO $pdo, int $walletId, float $amount): void
{
    $stmt = $pdo->prepare("SELECT name, balance FROM wallets WHERE id = ?");
    $stmt->execute([$walletId]);
    $w = $stmt->fetch();
    if (!$w) {
        if ($pdo->inTransaction()) {
            $pdo->rollBack();
        }
        json_out(['ok' => false, 'error' => 'Selected account/wallet not found'], 404);
    }
    $bal = (float)$w['balance'];
    if ($bal < $amount) {
        if ($pdo->inTransaction()) {
            $pdo->rollBack();
        }
        $avail = 'Rs ' . number_format(round($bal));
        $req = 'Rs ' . number_format(round($amount));
        json_out([
            'ok' => false,
            'error' => "Insufficient balance in {$w['name']} (Available: {$avail}, Required: {$req})",
        ], 400);
    }
}

function json_input(): array
{
    $raw = file_get_contents('php://input');
    if (!$raw) {
        return $_POST;
    }
    $decoded = json_decode($raw, true);
    return is_array($decoded) ? $decoded : $_POST;
}

function get_period_start(PDO $pdo): string
{
    $todayStart = date('Y-m-d 00:00:00');
    $lastClosed = $pdo->query("SELECT last_closed_at FROM shop_settings WHERE id = 1")->fetchColumn();
    if ($lastClosed && $lastClosed > $todayStart) {
        return $lastClosed;
    }
    return $todayStart;
}

function get_bootstrap_data(PDO $pdo): array
{
    $settings = $pdo->query("SELECT * FROM shop_settings WHERE id = 1")->fetch();
    if ($settings) {
        $settings['is_default_pin'] = (($settings['pin_code'] ?? '1234') === '1234');
        $settings['pin_enabled'] = (int)($settings['pin_enabled'] ?? 1);
        unset($settings['pin_code']);
    }
    $wallets = $pdo->query("SELECT * FROM wallets ORDER BY sort_order ASC, id ASC")->fetchAll();
    $categories = $pdo->query("SELECT * FROM categories ORDER BY sort_order ASC, name ASC")->fetchAll();
    $presets = $pdo->query("SELECT * FROM preset_items ORDER BY sort_order ASC, id ASC")->fetchAll();
    $customers = $pdo->query("SELECT * FROM customers ORDER BY balance DESC, name ASC")->fetchAll();

    $since = get_period_start($pdo);

    $stmtEarned = $pdo->prepare("SELECT COALESCE(SUM(total_amount), 0) FROM bills WHERE created_at >= ?");
    $stmtEarned->execute([$since]);
    $earnedToday = (float)$stmtEarned->fetchColumn();

    $stmtMoved = $pdo->prepare("SELECT COALESCE(SUM(amount), 0) FROM wallet_transactions WHERE created_at >= ?");
    $stmtMoved->execute([$since]);
    $movedFromTx = (float)$stmtMoved->fetchColumn();

    $stmtBankMoved = $pdo->prepare("SELECT COALESCE(SUM(amount), 0) FROM bank_receipts WHERE created_at >= ?");
    $stmtBankMoved->execute([$since]);
    $movedToday = $movedFromTx + (float)$stmtBankMoved->fetchColumn();

    $stmtBillsCount = $pdo->prepare("SELECT COUNT(*) FROM bills WHERE created_at >= ?");
    $stmtBillsCount->execute([$since]);
    $stmtBankCount = $pdo->prepare("SELECT COUNT(*) FROM bank_receipts WHERE created_at >= ?");
    $stmtBankCount->execute([$since]);
    $receiptsToday = (int)$stmtBillsCount->fetchColumn() + (int)$stmtBankCount->fetchColumn();

    $totalUdhaar = (float)$pdo->query("SELECT COALESCE(SUM(CASE WHEN balance > 0 THEN balance ELSE 0 END), 0) FROM customers")->fetchColumn();

    // Recent combined activity (last 8)
    $recent = $pdo->query("
        SELECT 'bill' AS kind, id, ('Bill #' || bill_number) AS title, ('Rs ' || CAST(ROUND(total_amount) AS INTEGER)) AS subtitle, total_amount AS amount, created_at FROM bills
        UNION ALL
        SELECT 'bank' AS kind, id, (bank_name || ' · ' || tx_type) AS title, COALESCE(NULLIF(party_name,''), tid, 'Receipt') AS subtitle, amount, created_at FROM bank_receipts
        UNION ALL
        SELECT 'wallet' AS kind, id, ('Wallet ' || UPPER(type)) AS title, COALESCE(NULLIF(note,''), 'Cash movement') AS subtitle, amount, created_at FROM wallet_transactions
        UNION ALL
        SELECT 'udhaar' AS kind, u.id, (c.name || ' (' || CASE WHEN u.type='gave' THEN 'Udhaar' ELSE 'Wasooli' END || ')') AS title, COALESCE(NULLIF(u.note,''), c.phone) AS subtitle, u.amount, u.created_at FROM udhaar_entries u JOIN customers c ON c.id = u.customer_id
        ORDER BY created_at DESC, id DESC
        LIMIT 8
    ")->fetchAll();

    return [
        'ok' => true,
        'settings' => $settings,
        'stats' => [
            'earned_today' => $earnedToday,
            'moved_today' => $movedToday,
            'receipts_today' => $receiptsToday,
            'total_udhaar' => $totalUdhaar,
            'period_since' => $since,
        ],
        'wallets' => $wallets,
        'categories' => $categories,
        'preset_items' => $presets,
        'customers' => $customers,
        'recent' => $recent,
    ];
}

try {
    if ($action === 'bootstrap') {
        json_out(get_bootstrap_data($pdo));
    }

    if ($action === 'save_bill') {
        $in = json_input();
        $items = $in['items'] ?? [];
        if (empty($items)) {
            json_out(['ok' => false, 'error' => 'Add at least one item to the bill.'], 400);
        }

        $pdo->beginTransaction();

        $settings = $pdo->query("SELECT * FROM shop_settings WHERE id = 1")->fetch();
        $billNumber = (int)$settings['next_bill_number'];

        $total = 0.0;
        $cleanItems = [];
        foreach ($items as $it) {
            $name = trim((string)($it['name'] ?? 'Item'));
            if ($name === '') $name = 'Item';
            $qty = max(1, (int)($it['qty'] ?? 1));
            $lineTotal = max(0, (float)($it['price'] ?? 0));
            $unitPrice = $qty > 0 ? ($lineTotal / $qty) : $lineTotal;
            $total += $lineTotal;
            $cleanItems[] = [
                'name' => $name,
                'qty' => $qty,
                'unit_price' => $unitPrice,
                'line_total' => $lineTotal,
            ];
        }

        $paidNow = isset($in['paid_now']) ? max(0, (float)$in['paid_now']) : $total;
        if ($paidNow > $total) {
            $paidNow = $total;
        }
        $udhaarAmt = max(0, $total - $paidNow);
        $walletId = !empty($in['wallet_id']) ? (int)$in['wallet_id'] : 1;
        $customerId = !empty($in['customer_id']) ? (int)$in['customer_id'] : null;

        if ($udhaarAmt > 0 && !$customerId && !empty($in['new_customer_name'])) {
            $cName = trim((string)$in['new_customer_name']);
            $cPhone = trim((string)($in['new_customer_phone'] ?? ''));
            $stmtC = $pdo->prepare("INSERT INTO customers (name, phone, balance) VALUES (?, ?, 0)");
            $stmtC->execute([$cName, $cPhone]);
            $customerId = (int)$pdo->lastInsertId();
        }

        $now = date('Y-m-d H:i:s');
        $stmtBill = $pdo->prepare("INSERT INTO bills (bill_number, total_amount, paid_amount, udhaar_amount, wallet_id, customer_id, note, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)");
        $stmtBill->execute([$billNumber, $total, $paidNow, $udhaarAmt, $walletId, $customerId, trim((string)($in['note'] ?? '')), $now]);
        $billId = (int)$pdo->lastInsertId();

        $stmtItem = $pdo->prepare("INSERT INTO bill_items (bill_id, item_name, quantity, unit_price, line_total) VALUES (?, ?, ?, ?, ?)");
        foreach ($cleanItems as $ci) {
            $stmtItem->execute([$billId, $ci['name'], $ci['qty'], $ci['unit_price'], $ci['line_total']]);
        }

        if ($paidNow > 0 && $walletId) {
            $stmtW = $pdo->prepare("UPDATE wallets SET balance = balance + ? WHERE id = ?");
            $stmtW->execute([$paidNow, $walletId]);
        }

        if ($udhaarAmt > 0 && $customerId) {
            $pdo->prepare("UPDATE customers SET balance = balance + ? WHERE id = ?")->execute([$udhaarAmt, $customerId]);
            $pdo->prepare("INSERT INTO udhaar_entries (customer_id, type, amount, note, bill_id, created_at) VALUES (?, 'gave', ?, ?, ?, ?)")
                ->execute([$customerId, $udhaarAmt, "Bill #{$billNumber} balance", $billId, $now]);
        }

        $pdo->prepare("UPDATE shop_settings SET next_bill_number = next_bill_number + 1 WHERE id = 1")->execute();
        $pdo->commit();

        $data = get_bootstrap_data($pdo);
        $data['bill'] = [
            'id' => $billId,
            'bill_number' => $billNumber,
            'total_amount' => $total,
            'paid_amount' => $paidNow,
            'udhaar_amount' => $udhaarAmt,
            'created_at' => $now,
            'items' => $cleanItems,
        ];
        json_out($data);
    }

    if ($action === 'get_bill') {
        $id = (int)($_GET['id'] ?? 0);
        $bill = $pdo->prepare("
            SELECT b.*, w.name AS wallet_name, c.name AS customer_name, c.phone AS customer_phone
            FROM bills b
            LEFT JOIN wallets w ON w.id = b.wallet_id
            LEFT JOIN customers c ON c.id = b.customer_id
            WHERE b.id = ?
        ");
        $bill->execute([$id]);
        $b = $bill->fetch();
        if (!$b) json_out(['ok' => false, 'error' => 'Bill not found'], 404);
        $items = $pdo->prepare("SELECT item_name AS name, quantity AS qty, unit_price, line_total FROM bill_items WHERE bill_id = ?");
        $items->execute([$id]);
        $b['items'] = $items->fetchAll();
        json_out(['ok' => true, 'bill' => $b]);
    }

    if ($action === 'get_bank_receipt') {
        $id = (int)($_GET['id'] ?? 0);
        $stmt = $pdo->prepare("
            SELECT br.*, w.name AS wallet_name
            FROM bank_receipts br
            LEFT JOIN wallets w ON w.id = br.wallet_id
            WHERE br.id = ?
        ");
        $stmt->execute([$id]);
        $rec = $stmt->fetch();
        if (!$rec) json_out(['ok' => false, 'error' => 'Receipt not found'], 404);
        json_out(['ok' => true, 'bank_receipt' => $rec]);
    }

    if ($action === 'get_voucher') {
        $kind = trim((string)($_GET['kind'] ?? ''));
        $id = (int)($_GET['id'] ?? 0);
        if ($id <= 0) json_out(['ok' => false, 'error' => 'Invalid voucher ID'], 400);

        if ($kind === 'bill') {
            $stmt = $pdo->prepare("
                SELECT b.*, w.name AS wallet_name, c.name AS customer_name, c.phone AS customer_phone
                FROM bills b
                LEFT JOIN wallets w ON w.id = b.wallet_id
                LEFT JOIN customers c ON c.id = b.customer_id
                WHERE b.id = ?
            ");
            $stmt->execute([$id]);
            $v = $stmt->fetch();
            if (!$v) json_out(['ok' => false, 'error' => 'Bill not found'], 404);
            $items = $pdo->prepare("SELECT item_name AS name, quantity AS qty, unit_price, line_total FROM bill_items WHERE bill_id = ?");
            $items->execute([$id]);
            $v['items'] = $items->fetchAll();
            json_out(['ok' => true, 'kind' => 'bill', 'voucher' => $v]);
        }

        if ($kind === 'bank') {
            $stmt = $pdo->prepare("
                SELECT br.*, w.name AS wallet_name
                FROM bank_receipts br
                LEFT JOIN wallets w ON w.id = br.wallet_id
                WHERE br.id = ?
            ");
            $stmt->execute([$id]);
            $v = $stmt->fetch();
            if (!$v) json_out(['ok' => false, 'error' => 'Bank receipt not found'], 404);
            json_out(['ok' => true, 'kind' => 'bank', 'voucher' => $v]);
        }

        if ($kind === 'wallet') {
            $stmt = $pdo->prepare("
                SELECT wt.*, wf.name AS from_wallet_name, wf.account_number AS from_account_number,
                       wto.name AS to_wallet_name, wto.account_number AS to_account_number
                FROM wallet_transactions wt
                LEFT JOIN wallets wf ON wf.id = wt.from_wallet_id
                LEFT JOIN wallets wto ON wto.id = wt.to_wallet_id
                WHERE wt.id = ?
            ");
            $stmt->execute([$id]);
            $v = $stmt->fetch();
            if (!$v) json_out(['ok' => false, 'error' => 'Wallet voucher not found'], 404);
            json_out(['ok' => true, 'kind' => 'wallet', 'voucher' => $v]);
        }

        if ($kind === 'udhaar') {
            $stmt = $pdo->prepare("
                SELECT u.*, c.name AS customer_name, c.phone AS customer_phone, c.balance AS customer_balance,
                       w.name AS wallet_name
                FROM udhaar_entries u
                JOIN customers c ON c.id = u.customer_id
                LEFT JOIN wallets w ON w.id = u.wallet_id
                WHERE u.id = ?
            ");
            $stmt->execute([$id]);
            $v = $stmt->fetch();
            if (!$v) json_out(['ok' => false, 'error' => 'Udhaar voucher not found'], 404);
            json_out(['ok' => true, 'kind' => 'udhaar', 'voucher' => $v]);
        }

        json_out(['ok' => false, 'error' => 'Unknown voucher kind'], 400);
    }

    if ($action === 'verify_pin') {
        $in = json_input();
        $pin = trim((string)($in['pin'] ?? ''));
        $saved = (string)$pdo->query("SELECT pin_code FROM shop_settings WHERE id = 1")->fetchColumn();
        if ($saved === '') $saved = '1234';
        json_out(['ok' => true, 'valid' => hash_equals($saved, $pin)]);
    }

    if ($action === 'update_pin') {
        $in = json_input();
        $newPin = trim((string)($in['new_pin'] ?? ''));
        $currentPin = trim((string)($in['current_pin'] ?? ''));
        $pinEnabled = array_key_exists('pin_enabled', $in) ? (int)(bool)$in['pin_enabled'] : null;

        $row = $pdo->query("SELECT pin_code, pin_enabled FROM shop_settings WHERE id = 1")->fetch();
        $saved = (string)($row['pin_code'] ?? '1234');

        if ($newPin !== '') {
            if (!preg_match('/^\d{4,6}$/', $newPin)) {
                json_out(['ok' => false, 'error' => 'PIN must be 4 to 6 digits'], 400);
            }
            if ($saved !== '1234' && $currentPin !== '' && !hash_equals($saved, $currentPin)) {
                json_out(['ok' => false, 'error' => 'Current PIN is incorrect'], 400);
            }
            $pdo->prepare("UPDATE shop_settings SET pin_code = ?, pin_enabled = 1 WHERE id = 1")->execute([$newPin]);
        } elseif ($pinEnabled !== null) {
            $pdo->prepare("UPDATE shop_settings SET pin_enabled = ? WHERE id = 1")->execute([$pinEnabled]);
        }
        json_out(get_bootstrap_data($pdo));
    }

    if ($action === 'add_preset_item') {
        $in = json_input();
        $name = trim((string)($in['name'] ?? ''));
        $price = max(0, (float)($in['price'] ?? 0));
        $category = trim((string)($in['category'] ?? 'General'));
        if ($category === '') $category = 'General';
        if ($name === '') json_out(['ok' => false, 'error' => 'Item name required'], 400);
        $maxCatSort = (int)$pdo->query("SELECT COALESCE(MAX(sort_order), 0) FROM categories")->fetchColumn();
        $pdo->prepare("INSERT OR IGNORE INTO categories (name, sort_order) VALUES (?, ?)")->execute([$category, $maxCatSort + 1]);
        $maxSort = (int)$pdo->query("SELECT COALESCE(MAX(sort_order), 0) FROM preset_items")->fetchColumn();
        $pdo->prepare("INSERT INTO preset_items (name, category, default_price, sort_order) VALUES (?, ?, ?, ?)")->execute([$name, $category, $price, $maxSort + 1]);
        json_out(get_bootstrap_data($pdo));
    }

    if ($action === 'update_preset_item') {
        $in = json_input();
        $id = (int)($in['id'] ?? 0);
        $name = trim((string)($in['name'] ?? ''));
        $price = max(0, (float)($in['price'] ?? 0));
        $category = trim((string)($in['category'] ?? 'General'));
        if ($category === '') $category = 'General';
        if ($id <= 0 || $name === '') json_out(['ok' => false, 'error' => 'Valid item ID and name required'], 400);
        $maxCatSort = (int)$pdo->query("SELECT COALESCE(MAX(sort_order), 0) FROM categories")->fetchColumn();
        $pdo->prepare("INSERT OR IGNORE INTO categories (name, sort_order) VALUES (?, ?)")->execute([$category, $maxCatSort + 1]);
        $pdo->prepare("UPDATE preset_items SET name = ?, category = ?, default_price = ? WHERE id = ?")->execute([$name, $category, $price, $id]);
        json_out(get_bootstrap_data($pdo));
    }

    if ($action === 'add_category') {
        $in = json_input();
        $name = trim((string)($in['name'] ?? ''));
        if ($name === '') json_out(['ok' => false, 'error' => 'Category name required'], 400);
        $maxSort = (int)$pdo->query("SELECT COALESCE(MAX(sort_order), 0) FROM categories")->fetchColumn();
        $pdo->prepare("INSERT OR IGNORE INTO categories (name, sort_order) VALUES (?, ?)")->execute([$name, $maxSort + 1]);
        json_out(get_bootstrap_data($pdo));
    }

    if ($action === 'delete_category') {
        $in = json_input();
        $id = (int)($in['id'] ?? 0);
        $stmt = $pdo->prepare("SELECT name FROM categories WHERE id = ?");
        $stmt->execute([$id]);
        $catName = $stmt->fetchColumn();
        if ($catName && $catName !== 'General') {
            $pdo->prepare("UPDATE preset_items SET category = 'General' WHERE category = ?")->execute([$catName]);
            $pdo->prepare("DELETE FROM categories WHERE id = ?")->execute([$id]);
        }
        json_out(get_bootstrap_data($pdo));
    }

    if ($action === 'delete_preset_item') {
        $in = json_input();
        $id = (int)($in['id'] ?? 0);
        $pdo->prepare("DELETE FROM preset_items WHERE id = ?")->execute([$id]);
        json_out(get_bootstrap_data($pdo));
    }

    if ($action === 'add_customer') {
        $in = json_input();
        $name = trim((string)($in['name'] ?? ''));
        $phone = trim((string)($in['phone'] ?? ''));
        $opening = max(0, (float)($in['opening_balance'] ?? 0));
        if ($name === '') json_out(['ok' => false, 'error' => 'Customer name is required'], 400);

        $pdo->beginTransaction();
        $pdo->prepare("INSERT INTO customers (name, phone, balance) VALUES (?, ?, ?)")->execute([$name, $phone, $opening]);
        $cid = (int)$pdo->lastInsertId();
        if ($opening > 0) {
            $pdo->prepare("INSERT INTO udhaar_entries (customer_id, type, amount, note) VALUES (?, 'gave', ?, 'Opening udhaar')")->execute([$cid, $opening]);
        }
        $pdo->commit();
        $data = get_bootstrap_data($pdo);
        $data['customer_id'] = $cid;
        json_out($data);
    }

    if ($action === 'customer_ledger') {
        $id = (int)($_GET['id'] ?? 0);
        $c = $pdo->prepare("SELECT * FROM customers WHERE id = ?");
        $c->execute([$id]);
        $customer = $c->fetch();
        if (!$customer) json_out(['ok' => false, 'error' => 'Customer not found'], 404);
        $e = $pdo->prepare("
            SELECT u.*, COALESCE(w.name, 'Credit Only') AS wallet_name
            FROM udhaar_entries u
            LEFT JOIN wallets w ON w.id = u.wallet_id
            WHERE u.customer_id = ?
            ORDER BY u.created_at DESC, u.id DESC
        ");
        $e->execute([$id]);
        json_out(['ok' => true, 'customer' => $customer, 'entries' => $e->fetchAll()]);
    }

    if ($action === 'add_udhaar_entry') {
        $in = json_input();
        $cid = (int)($in['customer_id'] ?? 0);
        $type = ($in['type'] ?? 'gave') === 'got' ? 'got' : 'gave';
        $amount = max(0, (float)($in['amount'] ?? 0));
        $note = trim((string)($in['note'] ?? ''));
        $walletId = !empty($in['wallet_id']) ? (int)$in['wallet_id'] : null;

        if ($cid <= 0 || $amount <= 0) {
            json_out(['ok' => false, 'error' => 'Valid customer and amount required'], 400);
        }

        $cRow = $pdo->prepare("SELECT name FROM customers WHERE id = ?");
        $cRow->execute([$cid]);
        $custName = $cRow->fetchColumn() ?: 'Customer';

        $pdo->beginTransaction();
        if ($type === 'gave' && $walletId) {
            require_wallet_balance($pdo, $walletId, $amount);
        }

        $now = date('Y-m-d H:i:s');
        $pdo->prepare("INSERT INTO udhaar_entries (customer_id, type, amount, note, wallet_id, created_at) VALUES (?, ?, ?, ?, ?, ?)")
            ->execute([$cid, $type, $amount, $note, $walletId, $now]);

        $delta = $type === 'gave' ? $amount : -$amount;
        $pdo->prepare("UPDATE customers SET balance = balance + ? WHERE id = ?")->execute([$delta, $cid]);

        if ($type === 'gave' && $walletId) {
            $pdo->prepare("UPDATE wallets SET balance = balance - ? WHERE id = ?")->execute([$amount, $walletId]);
            $pdo->prepare("INSERT INTO wallet_transactions (from_wallet_id, type, category, amount, note, created_at) VALUES (?, 'out', 'Udhaar Given', ?, ?, ?)")
                ->execute([$walletId, $amount, "Udhaar to {$custName}" . ($note ? ": $note" : ''), $now]);
        } elseif ($type === 'got' && $walletId) {
            $pdo->prepare("UPDATE wallets SET balance = balance + ? WHERE id = ?")->execute([$amount, $walletId]);
            $pdo->prepare("INSERT INTO wallet_transactions (to_wallet_id, type, category, amount, note, created_at) VALUES (?, 'in', 'Udhaar Received', ?, ?, ?)")
                ->execute([$walletId, $amount, "Udhaar from {$custName}" . ($note ? ": $note" : ''), $now]);
        }
        $pdo->commit();

        $data = get_bootstrap_data($pdo);
        $e = $pdo->prepare("
            SELECT u.*, COALESCE(w.name, 'Credit Only') AS wallet_name
            FROM udhaar_entries u
            LEFT JOIN wallets w ON w.id = u.wallet_id
            WHERE u.customer_id = ?
            ORDER BY u.created_at DESC, u.id DESC
        ");
        $e->execute([$cid]);
        $c = $pdo->prepare("SELECT * FROM customers WHERE id = ?");
        $c->execute([$cid]);
        $data['customer'] = $c->fetch();
        $data['entries'] = $e->fetchAll();
        json_out($data);
    }

    if ($action === 'wallet_tx') {
        $in = json_input();
        $type = $in['type'] ?? 'in'; // in, out, transfer
        $amount = max(0, (float)($in['amount'] ?? 0));
        $fromId = !empty($in['from_wallet_id']) ? (int)$in['from_wallet_id'] : null;
        $toId = !empty($in['to_wallet_id']) ? (int)$in['to_wallet_id'] : null;
        $note = trim((string)($in['note'] ?? ''));
        $category = trim((string)($in['category'] ?? 'General')) ?: 'General';

        if ($amount <= 0) json_out(['ok' => false, 'error' => 'Amount must be greater than 0'], 400);

        $pdo->beginTransaction();
        $now = date('Y-m-d H:i:s');
        if ($type === 'in' && $toId) {
            $pdo->prepare("UPDATE wallets SET balance = balance + ? WHERE id = ?")->execute([$amount, $toId]);
        } elseif ($type === 'out' && $fromId) {
            require_wallet_balance($pdo, $fromId, $amount);
            $pdo->prepare("UPDATE wallets SET balance = balance - ? WHERE id = ?")->execute([$amount, $fromId]);
        } elseif ($type === 'transfer' && $fromId && $toId && $fromId !== $toId) {
            require_wallet_balance($pdo, $fromId, $amount);
            $pdo->prepare("UPDATE wallets SET balance = balance - ? WHERE id = ?")->execute([$amount, $fromId]);
            $pdo->prepare("UPDATE wallets SET balance = balance + ? WHERE id = ?")->execute([$amount, $toId]);
        } else {
            $pdo->rollBack();
            json_out(['ok' => false, 'error' => 'Invalid wallet selection'], 400);
        }

        $pdo->prepare("INSERT INTO wallet_transactions (from_wallet_id, to_wallet_id, type, category, amount, note, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)")
            ->execute([$fromId, $toId, $type, $category, $amount, $note, $now]);
        $pdo->commit();
        json_out(get_bootstrap_data($pdo));
    }

    if ($action === 'add_wallet') {
        $in = json_input();
        $name = trim((string)($in['name'] ?? ''));
        $type = trim((string)($in['type'] ?? 'bank'));
        $accountNumber = trim((string)($in['account_number'] ?? ''));
        $color = trim((string)($in['color_hex'] ?? '#2563EB'));
        $balance = max(0, (float)($in['balance'] ?? 0));
        if ($name === '') json_out(['ok' => false, 'error' => 'Account / Wallet name required'], 400);
        $maxSort = (int)$pdo->query("SELECT COALESCE(MAX(sort_order), 0) FROM wallets")->fetchColumn();
        $pdo->prepare("INSERT INTO wallets (name, type, account_number, color_hex, balance, sort_order) VALUES (?, ?, ?, ?, ?, ?)")
            ->execute([$name, $type, $accountNumber, $color, $balance, $maxSort + 1]);
        json_out(get_bootstrap_data($pdo));
    }

    if ($action === 'update_wallet') {
        $in = json_input();
        $id = (int)($in['id'] ?? 0);
        $name = trim((string)($in['name'] ?? ''));
        $type = trim((string)($in['type'] ?? 'bank'));
        $accountNumber = trim((string)($in['account_number'] ?? ''));
        $color = trim((string)($in['color_hex'] ?? '#2563EB'));
        if ($id <= 0 || $name === '') json_out(['ok' => false, 'error' => 'Valid account ID and name required'], 400);
        $pdo->prepare("UPDATE wallets SET name = ?, type = ?, account_number = ?, color_hex = ? WHERE id = ?")
            ->execute([$name, $type, $accountNumber, $color, $id]);
        json_out(get_bootstrap_data($pdo));
    }

    if ($action === 'wallet_ledger') {
        $id = (int)($_GET['id'] ?? 0);
        $wStmt = $pdo->prepare("SELECT * FROM wallets WHERE id = ?");
        $wStmt->execute([$id]);
        $wallet = $wStmt->fetch();
        if (!$wallet) json_out(['ok' => false, 'error' => 'Account not found'], 404);

        $stmt = $pdo->prepare("
            SELECT 'wallet' AS kind, id, ('Wallet ' || UPPER(type)) AS title, COALESCE(NULLIF(note,''), 'Cash movement') AS subtitle,
                   amount, CASE WHEN to_wallet_id = ? THEN 'in' ELSE 'out' END AS direction, created_at
            FROM wallet_transactions
            WHERE from_wallet_id = ? OR to_wallet_id = ?
            UNION ALL
            SELECT 'bill' AS kind, id, ('Bill #' || bill_number) AS title, COALESCE(NULLIF(note,''), 'POS Sale') AS subtitle,
                   paid_amount AS amount, 'in' AS direction, created_at
            FROM bills
            WHERE wallet_id = ? AND paid_amount > 0
            UNION ALL
            SELECT 'bank' AS kind, id, (bank_name || ' · ' || tx_type) AS title, COALESCE(NULLIF(party_name,''), tid, 'Bank receipt') AS subtitle,
                   amount, CASE WHEN LOWER(tx_type) LIKE '%receive%' OR LOWER(tx_type) LIKE '%in%' THEN 'in' ELSE 'out' END AS direction, created_at
            FROM bank_receipts
            WHERE wallet_id = ?
            UNION ALL
            SELECT 'udhaar' AS kind, u.id, (c.name || ' · Wasooli') AS title, COALESCE(NULLIF(u.note,''), c.phone) AS subtitle,
                   u.amount, 'in' AS direction, u.created_at
            FROM udhaar_entries u
            JOIN customers c ON c.id = u.customer_id
            WHERE u.wallet_id = ? AND u.type = 'got'
            ORDER BY created_at DESC, id DESC
            LIMIT 100
        ");
        $stmt->execute([$id, $id, $id, $id, $id, $id]);
        json_out(['ok' => true, 'wallet' => $wallet, 'entries' => $stmt->fetchAll()]);
    }

    if ($action === 'save_bank_receipt') {
        $in = json_input();
        $bankName = trim((string)($in['bank_name'] ?? 'Bank / Wallet'));
        $txType = trim((string)($in['tx_type'] ?? 'Send Money'));
        $party = trim((string)($in['party_name'] ?? ''));
        $account = trim((string)($in['account_number'] ?? ''));
        $amount = max(0, (float)($in['amount'] ?? 0));
        $fee = max(0, (float)($in['fee'] ?? 0));
        $tid = trim((string)($in['tid'] ?? ''));
        $walletId = !empty($in['wallet_id']) ? (int)$in['wallet_id'] : null;
        $source = trim((string)($in['source_type'] ?? 'manual'));

        if ($amount <= 0) json_out(['ok' => false, 'error' => 'Amount is required'], 400);

        $pdo->beginTransaction();
        $isIncoming = stripos($txType, 'receive') !== false || stripos($txType, 'in') !== false;
        if ($walletId && !$isIncoming) {
            require_wallet_balance($pdo, $walletId, $amount);
        }

        $now = date('Y-m-d H:i:s');
        $pdo->prepare("INSERT INTO bank_receipts (source_type, bank_name, tx_type, party_name, account_number, amount, fee, tid, wallet_id, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)")
            ->execute([$source, $bankName, $txType, $party, $account, $amount, $fee, $tid, $walletId, $now]);
        $rid = (int)$pdo->lastInsertId();

        if ($walletId) {
            if ($isIncoming) {
                $pdo->prepare("UPDATE wallets SET balance = balance + ? WHERE id = ?")->execute([$amount, $walletId]);
            } else {
                $pdo->prepare("UPDATE wallets SET balance = balance - ? WHERE id = ?")->execute([$amount, $walletId]);
            }
        }
        $pdo->commit();

        $data = get_bootstrap_data($pdo);
        $data['bank_receipt'] = [
            'id' => $rid,
            'bank_name' => $bankName,
            'tx_type' => $txType,
            'party_name' => $party,
            'account_number' => $account,
            'amount' => $amount,
            'fee' => $fee,
            'tid' => $tid,
            'created_at' => $now,
        ];
        json_out($data);
    }

    if ($action === 'register') {
        $filter = $_GET['filter'] ?? 'all';
        $q = trim((string)($_GET['q'] ?? ''));
        $rows = $pdo->query("
            SELECT 'bill' AS kind, id, ('Bill #' || bill_number) AS title, ('Paid: Rs ' || CAST(ROUND(paid_amount) AS INTEGER) || CASE WHEN udhaar_amount > 0 THEN ' · Udhaar: Rs ' || CAST(ROUND(udhaar_amount) AS INTEGER) ELSE '' END) AS subtitle, total_amount AS amount, created_at FROM bills
            UNION ALL
            SELECT 'bank' AS kind, id, (bank_name || ' · ' || tx_type) AS title, COALESCE(NULLIF(party_name,''), tid, 'Bank receipt') AS subtitle, amount, created_at FROM bank_receipts
            UNION ALL
            SELECT 'wallet' AS kind, id, ('Wallet ' || UPPER(type)) AS title, COALESCE(NULLIF(note,''), 'Wallet entry') AS subtitle, amount, created_at FROM wallet_transactions
            UNION ALL
            SELECT 'udhaar' AS kind, u.id, (c.name || ' · ' || CASE WHEN u.type='gave' THEN 'Gave Udhaar' ELSE 'Received' END) AS title, COALESCE(NULLIF(u.note,''), c.phone) AS subtitle, u.amount, u.created_at FROM udhaar_entries u JOIN customers c ON c.id = u.customer_id
            ORDER BY created_at DESC, id DESC
            LIMIT 200
        ")->fetchAll();

        if ($filter !== 'all') {
            $rows = array_values(array_filter($rows, fn($r) => $r['kind'] === $filter));
        }
        if ($q !== '') {
            $ql = mb_strtolower($q);
            $rows = array_values(array_filter($rows, fn($r) => str_contains(mb_strtolower($r['title'] . ' ' . $r['subtitle']), $ql)));
        }
        json_out(['ok' => true, 'entries' => $rows]);
    }

    if ($action === 'reports') {
        $range = $_GET['range'] ?? 'today';
        $since = match ($range) {
            'week' => date('Y-m-d 00:00:00', strtotime('-6 days')),
            'month' => date('Y-m-01 00:00:00'),
            'all' => '1970-01-01 00:00:00',
            default => date('Y-m-d 00:00:00'),
        };

        $stmtS = $pdo->prepare("SELECT COUNT(*) AS cnt, COALESCE(SUM(total_amount),0) AS total, COALESCE(SUM(paid_amount),0) AS paid, COALESCE(SUM(udhaar_amount),0) AS udhaar FROM bills WHERE created_at >= ?");
        $stmtS->execute([$since]);
        $sales = $stmtS->fetch();

        $stmtTop = $pdo->prepare("
            SELECT bi.item_name, SUM(bi.quantity) AS qty, SUM(bi.line_total) AS revenue
            FROM bill_items bi
            JOIN bills b ON b.id = bi.bill_id
            WHERE b.created_at >= ?
            GROUP BY bi.item_name
            ORDER BY revenue DESC
            LIMIT 10
        ");
        $stmtTop->execute([$since]);
        $topItems = $stmtTop->fetchAll();

        $stmtU = $pdo->prepare("
            SELECT
                COALESCE(SUM(CASE WHEN type='gave' THEN amount ELSE 0 END), 0) AS gave,
                COALESCE(SUM(CASE WHEN type='got' THEN amount ELSE 0 END), 0) AS got
            FROM udhaar_entries WHERE created_at >= ?
        ");
        $stmtU->execute([$since]);
        $udhaarSummary = $stmtU->fetch();

        $stmtIn = $pdo->prepare("SELECT COALESCE(SUM(amount), 0) FROM wallet_transactions WHERE type = 'in' AND created_at >= ?");
        $stmtIn->execute([$since]);
        $incomeOther = (float)$stmtIn->fetchColumn();

        $stmtOut = $pdo->prepare("SELECT COALESCE(SUM(amount), 0) FROM wallet_transactions WHERE type = 'out' AND created_at >= ?");
        $stmtOut->execute([$since]);
        $expenses = (float)$stmtOut->fetchColumn();

        $incomeSales = (float)$sales['paid'];
        $totalIncome = $incomeSales + $incomeOther;
        $cashflow = [
            'income_sales' => $incomeSales,
            'income_other' => $incomeOther,
            'total_income' => $totalIncome,
            'expenses' => $expenses,
            'net_cashflow' => $totalIncome - $expenses,
        ];

        $stmtExpCat = $pdo->prepare("
            SELECT COALESCE(NULLIF(category, ''), 'General') AS category, SUM(amount) AS total
            FROM wallet_transactions
            WHERE type = 'out' AND created_at >= ?
            GROUP BY category
            ORDER BY total DESC
            LIMIT 8
        ");
        $stmtExpCat->execute([$since]);
        $expenseCategories = $stmtExpCat->fetchAll();

        $stmtSalesCat = $pdo->prepare("
            SELECT COALESCE(p.category, 'General') AS category, SUM(bi.line_total) AS total
            FROM bill_items bi
            JOIN bills b ON b.id = bi.bill_id
            LEFT JOIN preset_items p ON LOWER(p.name) = LOWER(bi.item_name)
            WHERE b.created_at >= ?
            GROUP BY category
            ORDER BY total DESC
            LIMIT 8
        ");
        $stmtSalesCat->execute([$since]);
        $salesCategories = $stmtSalesCat->fetchAll();

        $dailyChart = [];
        for ($i = 6; $i >= 0; $i--) {
            $d = date('Y-m-d', strtotime("-{$i} days"));
            $sB = $pdo->prepare("SELECT COALESCE(SUM(paid_amount), 0) FROM bills WHERE substr(created_at, 1, 10) = ?");
            $sB->execute([$d]);
            $sI = $pdo->prepare("SELECT COALESCE(SUM(amount), 0) FROM wallet_transactions WHERE type = 'in' AND substr(created_at, 1, 10) = ?");
            $sI->execute([$d]);
            $sO = $pdo->prepare("SELECT COALESCE(SUM(amount), 0) FROM wallet_transactions WHERE type = 'out' AND substr(created_at, 1, 10) = ?");
            $sO->execute([$d]);
            $dailyChart[] = [
                'day' => date('D', strtotime($d)),
                'date' => $d,
                'income' => (float)$sB->fetchColumn() + (float)$sI->fetchColumn(),
                'expense' => (float)$sO->fetchColumn(),
            ];
        }

        $closings = $pdo->query("SELECT * FROM daily_closings ORDER BY closed_at DESC LIMIT 15")->fetchAll();

        json_out([
            'ok' => true,
            'range' => $range,
            'sales' => $sales,
            'top_items' => $topItems,
            'udhaar_summary' => $udhaarSummary,
            'cashflow' => $cashflow,
            'expense_categories' => $expenseCategories,
            'sales_categories' => $salesCategories,
            'daily_chart' => $dailyChart,
            'closings' => $closings,
        ]);
    }

    if ($action === 'close_day') {
        $in = json_input();
        $boot = get_bootstrap_data($pdo);
        $actualMap = is_array($in['actual_balances'] ?? null) ? $in['actual_balances'] : [];
        $note = trim((string)($in['note'] ?? ''));
        $now = date('Y-m-d H:i:s');
        $today = date('Y-m-d');

        $auditWallets = [];
        $varianceTotal = 0.0;
        $actualCash = null;
        foreach ($boot['wallets'] as $w) {
            $wid = (string)$w['id'];
            $expected = (float)$w['balance'];
            $actual = array_key_exists($wid, $actualMap) && $actualMap[$wid] !== ''
                ? (float)$actualMap[$wid]
                : $expected;
            $variance = $actual - $expected;
            $varianceTotal += $variance;
            if ($w['type'] === 'cash' && $actualCash === null) {
                $actualCash = $actual;
            }
            $auditWallets[] = [
                'id' => (int)$w['id'],
                'name' => $w['name'],
                'type' => $w['type'],
                'balance' => $expected,
                'expected' => $expected,
                'actual' => $actual,
                'variance' => $variance,
            ];
        }
        if ($actualCash === null && isset($in['actual_cash']) && $in['actual_cash'] !== '') {
            $actualCash = (float)$in['actual_cash'];
        }

        $pdo->beginTransaction();
        $pdo->prepare("INSERT INTO daily_closings (closing_date, earned_total, moved_total, receipts_count, actual_cash, variance_total, note, balances_json, closed_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)")
            ->execute([
                $today,
                $boot['stats']['earned_today'],
                $boot['stats']['moved_today'],
                $boot['stats']['receipts_today'],
                $actualCash,
                $varianceTotal,
                $note,
                json_encode($auditWallets, JSON_UNESCAPED_UNICODE),
                $now,
            ]);
        $closingId = (int)$pdo->lastInsertId();
        $pdo->prepare("UPDATE shop_settings SET last_closed_at = ? WHERE id = 1")->execute([$now]);
        $pdo->commit();

        $data = get_bootstrap_data($pdo);
        $data['closing'] = [
            'id' => $closingId,
            'closing_date' => $today,
            'earned_total' => $boot['stats']['earned_today'],
            'moved_total' => $boot['stats']['moved_today'],
            'receipts_count' => $boot['stats']['receipts_today'],
            'actual_cash' => $actualCash,
            'variance_total' => $varianceTotal,
            'note' => $note,
            'wallets' => $auditWallets,
            'closed_at' => $now,
        ];
        json_out($data);
    }

    if ($action === 'update_settings') {
        $in = json_input();
        $fields = [];
        $params = [];
        foreach (['shop_name', 'address', 'phone', 'receipt_footer', 'printer_mac', 'printer_name', 'local_printer_share', 'local_print_url'] as $col) {
            if (array_key_exists($col, $in)) {
                $fields[] = "$col = ?";
                $params[] = trim((string)$in[$col]);
            }
        }
        if (array_key_exists('biometric_enabled', $in)) {
            $fields[] = "biometric_enabled = ?";
            $params[] = ((int)$in['biometric_enabled']) ? 1 : 0;
        }
        if (isset($in['next_bill_number'])) {
            $fields[] = "next_bill_number = ?";
            $params[] = max(1, (int)$in['next_bill_number']);
        }
        if ($fields) {
            $pdo->prepare("UPDATE shop_settings SET " . implode(', ', $fields) . " WHERE id = 1")->execute($params);
        }
        json_out(get_bootstrap_data($pdo));
    }

    $resolveWindowsShare = static function (string $share): string {
        if (preg_match('/^[A-Za-z0-9 _.-]+$/', $share)) {
            return '\\\\127.0.0.1\\' . $share;
        }
        if (preg_match('/^\\\\\\\\[A-Za-z0-9.-]+\\\\[A-Za-z0-9 _.-]+$/', $share)) {
            return $share;
        }
        return '';
    };

    $sendRawToShare = static function (string $raw, string $shareTarget): array {
        $tmpFile = sys_get_temp_dir() . DIRECTORY_SEPARATOR . 'raseed_print_' . uniqid('', true) . '.bin';
        if (file_put_contents($tmpFile, $raw) === false) {
            return [false, 'Failed to write temporary print buffer', 500];
        }
        $cmd = 'cmd /c copy /b ' . escapeshellarg($tmpFile) . ' ' . escapeshellarg($shareTarget) . ' 2>&1';
        $out = [];
        $code = 1;
        exec($cmd, $out, $code);
        @unlink($tmpFile);
        if ($code !== 0) {
            return [false, trim(implode(' ', $out)) ?: 'Failed to send job to ' . $shareTarget, 500];
        }
        return [true, '', 0];
    };

    if ($action === 'print_local') {
        $in = json_input();
        $b64 = (string)($in['escpos_base64'] ?? '');
        $raw = base64_decode($b64, true);
        if ($raw === false || $raw === '') {
            json_out(['ok' => false, 'error' => 'Invalid or empty ESC/POS print data'], 400);
        }

        $share = trim((string)($in['local_printer_share'] ?? ''));
        if ($share === '') {
            $share = trim((string)$pdo->query("SELECT local_printer_share FROM shop_settings WHERE id = 1")->fetchColumn());
        }
        if ($share === '') {
            json_out(['ok' => false, 'error' => 'Local printer share name is not configured (set it in More)'], 400);
        }

        $shareTarget = $resolveWindowsShare($share);
        if ($shareTarget === '') {
            json_out(['ok' => false, 'error' => 'Invalid printer share name. Use e.g. POS-80C or \\\\127.0.0.1\\POS-80C'], 400);
        }

        if (PHP_OS_FAMILY !== 'Windows') {
            json_out(['ok' => false, 'error' => 'Local Windows printer sharing requires a Windows host'], 400);
        }

        [$ok, $err, $code] = $sendRawToShare($raw, $shareTarget);
        if (!$ok) {
            json_out(['ok' => false, 'error' => $err, 'exit_code' => $code], 500);
        }

        json_out(['ok' => true, 'printer' => $shareTarget]);
    }

    if ($action === 'print_local_pdf') {
        $in = json_input();
        $pdfRaw = base64_decode((string)($in['pdf_base64'] ?? ''), true);
        if ($pdfRaw === false || strlen($pdfRaw) < 10) {
            json_out(['ok' => false, 'error' => 'Invalid or empty PDF data'], 400);
        }

        $share = trim((string)($in['local_printer_share'] ?? ''));
        if ($share === '') {
            $share = trim((string)$pdo->query("SELECT local_printer_share FROM shop_settings WHERE id = 1")->fetchColumn());
        }
        if ($share === '') {
            json_out(['ok' => false, 'error' => 'Local printer share name is not configured (set it in More)'], 400);
        }
        $shareTarget = $resolveWindowsShare($share);
        if ($shareTarget === '') {
            json_out(['ok' => false, 'error' => 'Invalid printer share name'], 400);
        }
        if (PHP_OS_FAMILY !== 'Windows') {
            json_out(['ok' => false, 'error' => 'Local Windows printer sharing requires a Windows host'], 400);
        }

        // Send shop header via raw ESC/POS first if provided
        $headerB64 = (string)($in['header_escpos_base64'] ?? '');
        if ($headerB64 !== '') {
            $headerRaw = base64_decode($headerB64, true);
            if ($headerRaw !== false && $headerRaw !== '') {
                $sendRawToShare($headerRaw, $shareTarget);
            }
        }

        $tmpPdf = sys_get_temp_dir() . DIRECTORY_SEPARATOR . 'raseed_pdf_' . uniqid('', true) . '.pdf';
        if (file_put_contents($tmpPdf, $pdfRaw) === false) {
            json_out(['ok' => false, 'error' => 'Failed to write temporary PDF'], 500);
        }

        $shareNameOnly = preg_replace('/^.*\\\\/', '', $shareTarget);
        $psScript = '$p = Get-Printer | Where-Object { $_.ShareName -eq ' . escapeshellarg($shareNameOnly) . ' -or $_.Name -eq ' . escapeshellarg($shareNameOnly) . ' } | Select-Object -First 1 -ExpandProperty Name; '
            . 'if (-not $p) { $p = ' . escapeshellarg($shareNameOnly) . ' }; '
            . 'Start-Process -FilePath ' . escapeshellarg($tmpPdf) . ' -Verb PrintTo -ArgumentList $p -Wait';
        $cmd = 'powershell -NoProfile -NonInteractive -Command ' . escapeshellarg($psScript) . ' 2>&1';
        $out = [];
        $code = 1;
        exec($cmd, $out, $code);
        @unlink($tmpPdf);

        if ($code !== 0) {
            $msg = trim(implode(' ', $out)) ?: 'Failed to print PDF on ' . $shareTarget;
            json_out(['ok' => false, 'error' => $msg], 500);
        }

        json_out(['ok' => true, 'printer' => $shareTarget]);
    }

    if ($action === 'checkpoint_db') {
        $pdo->exec('PRAGMA wal_checkpoint(TRUNCATE);');
        json_out(['ok' => true]);
    }

    if ($action === 'backup_db') {
        $pdo->exec('PRAGMA wal_checkpoint(TRUNCATE);');
        $sqlitePath = getenv('APP_SQLITE_PATH')
            ?: getenv('RASEED_SQLITE_PATH')
            ?: getenv('KIRYANA_SQLITE_PATH')
            ?: (__DIR__ . '/database/raseed_khata.db');
        if (!file_exists($sqlitePath)) {
            json_out(['ok' => false, 'error' => 'Database not found'], 404);
        }
        header('Content-Type: application/octet-stream');
        header('Content-Disposition: attachment; filename="raseed_khata_backup_' . date('Ymd_His') . '.db"');
        header('Content-Length: ' . filesize($sqlitePath));
        readfile($sqlitePath);
        exit;
    }

    if ($action === 'restore_db') {
        $tmpPath = null;
        if (!empty($_FILES['file']['tmp_name']) && is_uploaded_file($_FILES['file']['tmp_name'])) {
            $tmpPath = $_FILES['file']['tmp_name'];
            $bytes = file_get_contents($tmpPath);
        } else {
            $bytes = file_get_contents('php://input');
        }
        if (!$bytes || strlen($bytes) < 100 || substr($bytes, 0, 16) !== "SQLite format 3\0") {
            json_out(['ok' => false, 'error' => 'Invalid SQLite database file'], 400);
        }
        $sqlitePath = getenv('APP_SQLITE_PATH')
            ?: getenv('RASEED_SQLITE_PATH')
            ?: getenv('KIRYANA_SQLITE_PATH')
            ?: (__DIR__ . '/database/raseed_khata.db');
        $pdo = null;
        @unlink($sqlitePath . '-wal');
        @unlink($sqlitePath . '-shm');
        if (file_put_contents($sqlitePath, $bytes) === false) {
            json_out(['ok' => false, 'error' => 'Failed to write database file'], 500);
        }
        $newPdo = new PDO('sqlite:' . $sqlitePath, null, null, [
            PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION,
            PDO::ATTR_DEFAULT_FETCH_MODE => PDO::FETCH_ASSOC,
        ]);
        $newPdo->exec('PRAGMA journal_mode = WAL;');
        ensure_raseed_migrations($newPdo);
        json_out(['ok' => true]);
    }

    json_out(['ok' => false, 'error' => "Unknown action: $action"], 400);
} catch (Throwable $e) {
    if ($pdo->inTransaction()) {
        $pdo->rollBack();
    }
    json_out(['ok' => false, 'error' => $e->getMessage()], 500);
}
