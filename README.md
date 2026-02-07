# Groot Core 🌱

**Central Intelligence for Drive Lah's AI Developer.**

This repository contains the source code, logic, and documentation for **Groot**, the automated coding bot that handles Jira tickets, writes code, and manages the deployment workflow.

## 📂 Repository Structure

*   **`coding_bot.js`**: 🧠 The main brain. Node.js script that interfaces with OpenAI Codex, handles file discovery, and executes git operations.
*   **`lambda_function.js`**: ⚡ The AWS Lambda router that captures Jira webhooks and dispatches GitHub Actions.
*   **`jira-codex-task.yml`**: 🔄 The GitHub Actions workflow file that orchestrates the bot execution.
*   **`FLOW_DIAGRAM.mmd`**: 📊 Mermaid flowchart showing the complete automation flow.
*   **`FLOW_EXPLAINED.md`**: 📖 Step-by-step explanation of how Groot works from ticket assignment to PR.
*   **`SETUP.md`**: 🛠️ Instructions for provisioning the EC2 runner.
*   **`MAINTENANCE.md`**: 🔋 Guide for renewing tokens and server management.
*   **`ARCHITECTURE.md`**: 🏗️ Technical architecture overview.

## 🚀 Quick Sync
When you update `coding_bot.js` here, remember to propagate it to the active repositories:
*   `drive-lah/Web`
*   `drive-lah/Server`
*   `drive-lah/arnor-2.0`

*(Future Goal: Update consumer repos to checkout this repo dynamically so manual copying is no longer needed.)*
