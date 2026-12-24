# PHP App to Offline Android APK Template

Turn any PHP/MySQL web application into a **fully offline Android APK** with embedded **PHP 8.3 + SQLite3** and **automatic GitHub Releases OTA updates**.

## For AI Agents
Read [`TEMPLATE_AGENT_GUIDE.md`](./TEMPLATE_AGENT_GUIDE.md) before making any changes. It contains the full migration checklist, MySQL-to-SQLite3 conversion rules, Android/Gradle customization steps, and NDK/build pitfalls to avoid.

## Included Components
- `android/` — Android WebView + embedded PHP server wrapper (`MainActivity.java`)
- `.github/workflows/build.yml` — Automated NDK PHP 8.3 + SQLite3 cross-compilation, APK build, and rolling OTA release
- `config/sqlite_mysqli.php` — Lightweight `mysqli`-compatible wrapper over `PDO('sqlite:...')`
- `TEMPLATE_AGENT_GUIDE.md` — Complete agent setup & migration playbook
