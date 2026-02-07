# 🚀 Groot Cloud Setup Guide

Instructions for setting up a new EC2 instance for Groot.

## 1. Instance Specs (AWS EC2)
*   **Region**: `ap-southeast-1` (Singapore)
*   **Type**: `t3.micro` (On-Demand) or `t3.small` (Spot)
*   **OS**: Ubuntu 22.04 LTS (x86_64)
*   **Storage**: 8GB gp3 (Default)
*   **Security Group**: Allow SSH (22) from your IP.

## 2. Installation Script
Run this as the `ubuntu` user after connecting via SSH.

```bash
# 1. Install Node.js 20 & Dependencies
curl -fsSL https://deb.nodesource.com/setup_20.x | sudo -E bash -
sudo apt-get install -y nodejs unzip

# 2. Install Codex CLI
sudo npm install -g @openai/codex

# 3. Setup Authentication (See MAINTENANCE.md for the token paste step)
mkdir -p ~/.codex
nano ~/.codex/auth.json 
# [PASTE TOKEN HERE]
# Verify: codex whoami (Select "Allow" if asked)

# 4. Install GitHub Runner
mkdir -p ~/actions-runner && cd ~/actions-runner
curl -o actions-runner-linux-x64-2.331.0.tar.gz -L https://github.com/actions/runner/releases/download/v2.331.0/actions-runner-linux-x64-2.331.0.tar.gz
tar xzf ./actions-runner-linux-x64-2.331.0.tar.gz

# 5. Configure Runner (Get Token from GitHub Org Settings -> Actions -> Runners)
./config.sh --url https://github.com/drive-lah --token YOUR_GITHUB_TOKEN
# Name: Groot-Bot
# Group: Default
# Labels: self-hosted, Linux, X64

# 6. Install as System Service (Runs 24/7)
sudo ./svc.sh install
sudo ./svc.sh start
```

## 3. GitHub Secrets
The repositories (`Web`, `Server`, `arnor-2.0`) need these secrets in GitHub Actions:
*   `JIRA_EMAIL`: Your Jira email.
*   `JIRA_API_TOKEN`: Your Jira API Token.
*   `GH_BOT_TOKEN`: A GitHub Personal Access Token (Classic) with `repo` and `workflow` scopes for raising PRs.
