# 🏗️ Groot Architecture v2.0

## High-Level Flow
```mermaid
graph TD
    A[Jira Ticket Assigned] -->|Webhook| B(AWS Lambda)
    B -->|Calculate Branch/Repo| C{GitHub Dispatch}
    C -->|Wake Up Runner| D[EC2 Groot-Bot]
    
    subgraph "Groot Brain (EC2)"
    D --> E[Checkout Code]
    E --> F[Smart File Discovery]
    F --> G[Codex Code Generation]
    G --> H[Commit & Push]
    end
    
    H --> I[Create PR]
    I --> J[Transition Jira to 'PR Raised']
```

## Component Roles

### 1. AWS Lambda (`lambda_function.js`)
*   **Role**: The Router.
*   **Trigger**: Jira Automation Rule (Webhook).
*   **Logic**: Parses the Jira payload, determines the correct GitHub repository (`Web` vs `Server`) and the target branch (e.g., `sg-staging` vs `au-staging`) based on ticket fields.
*   **Output**: Fires a `repository_dispatch` event to GitHub.

### 2. GitHub Actions (`jira-codex-task.yml`)
*   **Role**: The Orchestrator.
*   **Trigger**: `repository_dispatch` event from Lambda.
*   **Job**: defining the environment variables (`ISSUE_KEY`, `SUMMARY`, etc.) and invoking the runner.

### 3. Groot Bot (`coding_bot.js`)
*   **Role**: The Developer (Intelligence).
*   **Environment**: Runs on the EC2 `t3.micro` instance.
*   **Key Capabilities**:
    *   **Smart Discovery**: Scans the codebase for files matching Jira keywords.
    *   **Contextual Coding**: Reads existing file content to generate accurate diffs via Codex.
    *   **Jira IO**: Posts PR links and transitions ticket status using HTTP/1.1.

### 4. Drive Lah Infrastructure
*   **AWS Region**: `ap-southeast-1`
*   **Instance**: `Groot-Bot` (`t3.micro` On-Demand).
