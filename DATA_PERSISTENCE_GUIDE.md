# Survive Uninstall: Persistent SQLite Database Guide for `PHP-APP-TEMPLETE`

By default, Android deletes `/data/data/<package>/files/` when an app is uninstalled. To ensure user data **never gets deleted on uninstall/reinstall**:

---

## Architecture: Fast Internal DB + Persistent External Mirror
1. **Live SQLite DB** stays in `getFilesDir()/<app>.db` (fast WAL mode, zero SD-card locking issues).
2. **Persistent Backup Mirror** is stored in public shared storage:
   `/sdcard/Documents/<AppName>/<app>_auto.db` (survives app uninstall!).
3. **Auto-Sync (`onStop` / `onDestroy`)**:
   - Calls `PRAGMA wal_checkpoint(TRUNCATE)` via `api.php?action=checkpoint_db`.
   - Copies the checkpointed `.db` atomically (`.tmp` -> rename) to `Documents/<AppName>/<app>_auto.db`.
4. **Auto-Restore on Reinstall (`bootOfflineServer` + `onResume`)**:
   - If `getFilesDir()/<app>.db` does not exist on launch and storage permission is granted, it restores `Documents/<AppName>/<app>_auto.db` before starting PHP.
   - **Critical Race-Condition Guard**: On Android 11+, `MANAGE_EXTERNAL_STORAGE` is granted *after* first launch. Set a flag `needs_ext_restore_check = true` when permission is missing so:
     - `syncExternalBackup()` does **not** overwrite the old backup with a fresh empty DB.
     - `onResume()` restores the old backup as soon as the user grants `All files access` and reloads the `WebView`.

---

## Required `AndroidManifest.xml` Entries
```xml
<uses-permission android:name="android.permission.READ_EXTERNAL_STORAGE" android:maxSdkVersion="32" />
<uses-permission android:name="android.permission.WRITE_EXTERNAL_STORAGE" android:maxSdkVersion="29" />
<uses-permission android:name="android.permission.MANAGE_EXTERNAL_STORAGE" />

<application
    android:requestLegacyExternalStorage="true"
    ...>
```

## Required PHP Endpoint (`api.php?action=checkpoint_db`)
```php
if ($action === 'checkpoint_db') {
    $pdo->exec('PRAGMA wal_checkpoint(TRUNCATE);');
    json_out(['ok' => true]);
}
```
