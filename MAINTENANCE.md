# 🛠️ Groot Bot Maintenance Guide

## 1. Renewing the Codex Token (Every 30-45 Dig)
The OpenAI/ChatGPT session token expires periodically. When the bot stops working (logs show "Unauthorized" or 401), follow these steps:

1.  **On your Local Mac**:
    ```bash
    # Login to refresh the local token
    codex login
    
    # Copy the new token
    cat ~/.codex/auth.json
    # Copy the ENTIRE JSON output (starting with {)
    ```

2.  **On the Cloud Server (Termius)**:
    *   Connect to `Groot-Bot` (`13.229.216.221`).
    *   Edit the auth file:
        ```bash
        nano ~/.codex/auth.json
        ```
    *   **Delete** the old content (`Ctrl+K` cuts lines).
    *   **Paste** the new JSON from your Mac.
    *   **Save**: `Ctrl+O` -> `Enter` -> `Ctrl+X`.

3.  **Verify**:
    ```bash
    codex whoami
    # Should show your email
    ```
    *No restart required. The bot picks up the new token immediately.*

## 2. Server Management
The bot runs as a system service named `actions.runner.drive-lah.Groot-Bot.service`.

-   **Check Status**: `sudo ./svc.sh status` (inside `~/actions-runner`)
-   **Restart Bot**: `sudo ./svc.sh restart`
-   **View Live Logs**: `journalctl -u actions.runner.drive-lah.Groot-Bot.service -f`

## 3. Deployment Updates
If you update `coding_bot.js` in this repo:
1.  Push changes to `main`.
2.  (Currently) You must manually copy the file to `Web`, `Server`, and `arnor-2.0` repositories until we integrate the centralized checkout flow.
