<?php
/**
 * Raseed Khata — Dual-Mode Database Connection (SQLite3 offline / Android APK / XAMPP)
 */

function get_db(): PDO
{
    static $pdo = null;
    if ($pdo !== null) {
        return $pdo;
    }

    $sqlitePath = getenv('APP_SQLITE_PATH')
        ?: getenv('RASEED_SQLITE_PATH')
        ?: getenv('KIRYANA_SQLITE_PATH')
        ?: (__DIR__ . '/../database/raseed_khata.db');

    $dir = dirname($sqlitePath);
    if (!is_dir($dir)) {
        @mkdir($dir, 0775, true);
    }

    $needsInit = !file_exists($sqlitePath) || filesize($sqlitePath) === 0;

    $pdo = new PDO('sqlite:' . $sqlitePath, null, null, [
        PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION,
        PDO::ATTR_DEFAULT_FETCH_MODE => PDO::FETCH_ASSOC,
    ]);

    $pdo->exec('PRAGMA journal_mode = WAL;');
    $pdo->exec('PRAGMA synchronous = NORMAL;');
    $pdo->exec('PRAGMA foreign_keys = ON;');

    if ($needsInit) {
        require_once __DIR__ . '/setup.php';
        init_raseed_database($pdo);
    } else {
        // Ensure schema exists even if file was created empty
        $check = $pdo->query("SELECT name FROM sqlite_master WHERE type='table' AND name='shop_settings'")->fetch();
        if (!$check) {
            require_once __DIR__ . '/setup.php';
            init_raseed_database($pdo);
        } else {
            ensure_raseed_migrations($pdo);
        }
    }

    return $pdo;
}

function ensure_raseed_migrations(PDO $pdo): void
{
    $cols = static function (string $table) use ($pdo): array {
        $rows = $pdo->query("PRAGMA table_info($table)")->fetchAll();
        return array_column($rows, 'name');
    };

    $shopCols = $cols('shop_settings');
    if (!in_array('pin_code', $shopCols, true)) {
        $pdo->exec("ALTER TABLE shop_settings ADD COLUMN pin_code TEXT NOT NULL DEFAULT '1234'");
    }
    if (!in_array('pin_enabled', $shopCols, true)) {
        $pdo->exec("ALTER TABLE shop_settings ADD COLUMN pin_enabled INTEGER NOT NULL DEFAULT 1");
    }
    if (!in_array('local_printer_share', $shopCols, true)) {
        $pdo->exec("ALTER TABLE shop_settings ADD COLUMN local_printer_share TEXT NOT NULL DEFAULT ''");
    }
    if (!in_array('local_print_url', $shopCols, true)) {
        $pdo->exec("ALTER TABLE shop_settings ADD COLUMN local_print_url TEXT NOT NULL DEFAULT ''");
    }
    if (!in_array('biometric_enabled', $shopCols, true)) {
        $pdo->exec("ALTER TABLE shop_settings ADD COLUMN biometric_enabled INTEGER NOT NULL DEFAULT 1");
    }

    $walletCols = $cols('wallets');
    if (!in_array('account_number', $walletCols, true)) {
        $pdo->exec("ALTER TABLE wallets ADD COLUMN account_number TEXT NOT NULL DEFAULT ''");
    }

    $itemCols = $cols('preset_items');
    if (!in_array('category', $itemCols, true)) {
        $pdo->exec("ALTER TABLE preset_items ADD COLUMN category TEXT NOT NULL DEFAULT 'General'");
    }

    $wtCols = $cols('wallet_transactions');
    if (!in_array('category', $wtCols, true)) {
        $pdo->exec("ALTER TABLE wallet_transactions ADD COLUMN category TEXT NOT NULL DEFAULT 'General'");
    }

    $dcCols = $cols('daily_closings');
    if (!in_array('variance_total', $dcCols, true)) {
        $pdo->exec("ALTER TABLE daily_closings ADD COLUMN variance_total REAL NOT NULL DEFAULT 0");
    }

    $pdo->exec("
        CREATE TABLE IF NOT EXISTS categories (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            name TEXT NOT NULL UNIQUE,
            sort_order INTEGER NOT NULL DEFAULT 0
        );
    ");
    $catCount = (int)$pdo->query("SELECT COUNT(*) FROM categories")->fetchColumn();
    if ($catCount === 0) {
        $stmtCat = $pdo->prepare("INSERT OR IGNORE INTO categories (name, sort_order) VALUES (?, ?)");
        foreach ([['Mobile Load', 1], ['Cables & Chargers', 2], ['Accessories', 3], ['Audio & Lights', 4], ['Services', 5], ['General', 6]] as $cat) {
            $stmtCat->execute($cat);
        }
    }
}
