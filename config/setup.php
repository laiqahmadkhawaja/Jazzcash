<?php
/**
 * Raseed Khata — SQLite3 Schema & Default Seed Data
 */

function init_raseed_database(PDO $pdo): void
{
    $pdo->exec("
        CREATE TABLE IF NOT EXISTS shop_settings (
            id INTEGER PRIMARY KEY CHECK (id = 1),
            shop_name TEXT NOT NULL DEFAULT 'RMG Communication',
            address TEXT NOT NULL DEFAULT 'Punjab Society Lahore',
            phone TEXT NOT NULL DEFAULT '03338889973',
            receipt_footer TEXT NOT NULL DEFAULT 'Shukriya! Dobara tashreef layen.',
            next_bill_number INTEGER NOT NULL DEFAULT 7,
            printer_mac TEXT DEFAULT '',
            printer_name TEXT DEFAULT '',
            last_closed_at TEXT DEFAULT NULL,
            pin_code TEXT NOT NULL DEFAULT '1234',
            pin_enabled INTEGER NOT NULL DEFAULT 1
        );

        CREATE TABLE IF NOT EXISTS wallets (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            name TEXT NOT NULL,
            type TEXT NOT NULL DEFAULT 'cash',
            account_number TEXT NOT NULL DEFAULT '',
            color_hex TEXT NOT NULL DEFAULT '#134632',
            balance REAL NOT NULL DEFAULT 0,
            sort_order INTEGER NOT NULL DEFAULT 0
        );

        CREATE TABLE IF NOT EXISTS categories (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            name TEXT NOT NULL UNIQUE,
            sort_order INTEGER NOT NULL DEFAULT 0
        );

        CREATE TABLE IF NOT EXISTS preset_items (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            name TEXT NOT NULL,
            category TEXT NOT NULL DEFAULT 'General',
            default_price REAL NOT NULL DEFAULT 0,
            sort_order INTEGER NOT NULL DEFAULT 0
        );

        CREATE TABLE IF NOT EXISTS customers (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            name TEXT NOT NULL,
            phone TEXT NOT NULL DEFAULT '',
            balance REAL NOT NULL DEFAULT 0,
            created_at TEXT NOT NULL DEFAULT (datetime('now', 'localtime'))
        );

        CREATE TABLE IF NOT EXISTS bills (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            bill_number INTEGER NOT NULL,
            total_amount REAL NOT NULL DEFAULT 0,
            paid_amount REAL NOT NULL DEFAULT 0,
            udhaar_amount REAL NOT NULL DEFAULT 0,
            wallet_id INTEGER DEFAULT NULL,
            customer_id INTEGER DEFAULT NULL,
            note TEXT DEFAULT '',
            created_at TEXT NOT NULL DEFAULT (datetime('now', 'localtime'))
        );

        CREATE TABLE IF NOT EXISTS bill_items (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            bill_id INTEGER NOT NULL,
            item_name TEXT NOT NULL,
            quantity INTEGER NOT NULL DEFAULT 1,
            unit_price REAL NOT NULL DEFAULT 0,
            line_total REAL NOT NULL DEFAULT 0,
            FOREIGN KEY (bill_id) REFERENCES bills(id) ON DELETE CASCADE
        );

        CREATE TABLE IF NOT EXISTS udhaar_entries (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            customer_id INTEGER NOT NULL,
            type TEXT NOT NULL,
            amount REAL NOT NULL DEFAULT 0,
            note TEXT DEFAULT '',
            wallet_id INTEGER DEFAULT NULL,
            bill_id INTEGER DEFAULT NULL,
            created_at TEXT NOT NULL DEFAULT (datetime('now', 'localtime')),
            FOREIGN KEY (customer_id) REFERENCES customers(id) ON DELETE CASCADE
        );

        CREATE TABLE IF NOT EXISTS wallet_transactions (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            from_wallet_id INTEGER DEFAULT NULL,
            to_wallet_id INTEGER DEFAULT NULL,
            type TEXT NOT NULL,
            category TEXT NOT NULL DEFAULT 'General',
            amount REAL NOT NULL DEFAULT 0,
            note TEXT DEFAULT '',
            created_at TEXT NOT NULL DEFAULT (datetime('now', 'localtime'))
        );

        CREATE TABLE IF NOT EXISTS bank_receipts (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            source_type TEXT NOT NULL DEFAULT 'manual',
            bank_name TEXT NOT NULL,
            tx_type TEXT NOT NULL DEFAULT 'Send Money',
            party_name TEXT DEFAULT '',
            account_number TEXT DEFAULT '',
            amount REAL NOT NULL DEFAULT 0,
            fee REAL NOT NULL DEFAULT 0,
            tid TEXT DEFAULT '',
            wallet_id INTEGER DEFAULT NULL,
            created_at TEXT NOT NULL DEFAULT (datetime('now', 'localtime'))
        );

        CREATE TABLE IF NOT EXISTS daily_closings (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            closing_date TEXT NOT NULL,
            earned_total REAL NOT NULL DEFAULT 0,
            moved_total REAL NOT NULL DEFAULT 0,
            receipts_count INTEGER NOT NULL DEFAULT 0,
            actual_cash REAL DEFAULT NULL,
            variance_total REAL NOT NULL DEFAULT 0,
            note TEXT DEFAULT '',
            balances_json TEXT DEFAULT '{}',
            closed_at TEXT NOT NULL DEFAULT (datetime('now', 'localtime'))
        );
    ");

    // Seed shop settings if empty
    $count = (int)$pdo->query("SELECT COUNT(*) FROM shop_settings")->fetchColumn();
    if ($count === 0) {
        $pdo->exec("
            INSERT INTO shop_settings (id, shop_name, address, phone, receipt_footer, next_bill_number)
            VALUES (1, 'RMG Communication', 'Punjab Society Lahore', '03338889973', 'Shukriya! Dobara tashreef layen.', 7);
        ");
    }

    // Seed wallets if empty
    $wCount = (int)$pdo->query("SELECT COUNT(*) FROM wallets")->fetchColumn();
    if ($wCount === 0) {
        $stmt = $pdo->prepare("INSERT INTO wallets (name, type, color_hex, balance, sort_order) VALUES (?, ?, ?, ?, ?)");
        $wallets = [
            ['Galla (Cash)', 'cash', '#134632', 23200, 1],
            ['JazzCash', 'jazzcash', '#DC2626', 3000, 2],
            ['Easypaisa', 'easypaisa', '#16A34A', 5340, 3],
        ];
        foreach ($wallets as $w) {
            $stmt->execute($w);
        }
    }

    // Seed categories if empty
    $catCount = (int)$pdo->query("SELECT COUNT(*) FROM categories")->fetchColumn();
    if ($catCount === 0) {
        $stmtCat = $pdo->prepare("INSERT OR IGNORE INTO categories (name, sort_order) VALUES (?, ?)");
        $cats = [
            ['Mobile Load', 1],
            ['Cables & Chargers', 2],
            ['Accessories', 3],
            ['Audio & Lights', 4],
            ['Services', 5],
            ['General', 6],
        ];
        foreach ($cats as $cat) {
            $stmtCat->execute($cat);
        }
    }

    // Seed preset items if empty
    $iCount = (int)$pdo->query("SELECT COUNT(*) FROM preset_items")->fetchColumn();
    if ($iCount === 0) {
        $stmt = $pdo->prepare("INSERT INTO preset_items (name, category, default_price, sort_order) VALUES (?, ?, ?, ?)");
        $items = [
            ['Jazz load', 'Mobile Load', 100, 1],
            ['Telenor load', 'Mobile Load', 100, 2],
            ['Zong load', 'Mobile Load', 100, 3],
            ['Ufone load', 'Mobile Load', 100, 4],
            ['Charger', 'Cables & Chargers', 450, 5],
            ['Data cable', 'Cables & Chargers', 250, 6],
            ['Mobile cover', 'Accessories', 300, 7],
            ['Photocopy', 'Services', 20, 8],
            ['Glass Protector', 'Accessories', 150, 9],
            ['Gionee', 'Accessories', 600, 10],
            ['Wireless Earbuds', 'Audio & Lights', 2500, 11],
            ['Mobile Back Sheet', 'Accessories', 150, 12],
            ['Ringlight', 'Audio & Lights', 2350, 13],
            ['Plokama U160', 'Audio & Lights', 2800, 14],
            ['C to C Cable', 'Cables & Chargers', 1000, 15],
        ];
        foreach ($items as $it) {
            $stmt->execute($it);
        }
    }

    // Seed sample udhaar customers if empty (matching video)
    $cCount = (int)$pdo->query("SELECT COUNT(*) FROM customers")->fetchColumn();
    if ($cCount === 0) {
        $stmtC = $pdo->prepare("INSERT INTO customers (name, phone, balance) VALUES (?, ?, ?)");
        $stmtE = $pdo->prepare("INSERT INTO udhaar_entries (customer_id, type, amount, note) VALUES (?, 'gave', ?, 'Opening balance')");
        $customers = [
            ['Riaz', '03214944450', 3000],
            ['Ahmad Shop #22', '03454944450', 2400],
            ['Rizwan Shop #12', '03334944450', 1500],
            ['Ali Shop #5', '03134944450', 1200],
        ];
        foreach ($customers as $c) {
            $stmtC->execute($c);
            $cid = (int)$pdo->lastInsertId();
            $stmtE->execute([$cid, $c[2]]);
        }
    }
}
