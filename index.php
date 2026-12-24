<?php
// Starter entry point — replace with your PHP application files.
header('Content-Type: text/html; charset=utf-8');
$phpVersion = phpversion();
$sqliteOk = extension_loaded('pdo_sqlite') ? 'OK' : 'Missing';
echo "<h1>PHP Offline Android Template</h1>";
echo "<p>PHP Version: <strong>{$phpVersion}</strong></p>";
echo "<p>PDO SQLite: <strong>{$sqliteOk}</strong></p>";
