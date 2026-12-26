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
        }
    }

    return $pdo;
}
