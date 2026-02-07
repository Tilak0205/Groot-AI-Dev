# 🌿 Groot Flow Explained

## The Complete Journey: From Jira Ticket to Pull Request

### Step 1: Assignment Trigger
**What happens:** You assign a Jira ticket to the user `groot-ai-dev`.

**Behind the scenes:** Jira's automation rule detects the assignment and fires a webhook to your AWS Lambda function.

---

### Step 2: Lambda Routing (The Brain)
**What happens:** The Lambda function receives the Jira payload.

**Logic:**
1. **Extracts** the ticket fields:
   - `Region` (AU or SG)
   - `Scope` (Web, Server, or Arnor)
   - `Summary`, `Description`, `Issue Key`

2. **Determines** the target:
   - **Repository**: Based on `Scope`
     - Web → `drive-lah/Web`
     - Server → `drive-lah/Server`
     - Arnor → `drive-lah/arnor-2.0`
   
   - **Branch**: Based on `Region`
     - AU → `au-staging` or `production`
     - SG → `sg-staging` or `prod-sg`

3. **Dispatches** a `repository_dispatch` event to GitHub with all the metadata.

---

### Step 3: GitHub Actions Activation
**What happens:** The target repository receives the dispatch event.

**Workflow:** The `.github/workflows/jira-codex-task.yml` file springs into action:
1. Checks out the correct branch (e.g., `sg-staging`).
2. Sets up Node.js 20.
3. Configures git identity as "Groot".
4. Runs `node .github/scripts/coding_bot.js`.

---

### Step 4: Code Generation (Codex)
**What happens:** The bot analyzes the ticket and generates the necessary code changes.

**Process:** Codex reads the codebase, understands the requirements, and writes the code to fix the issue.

---

### Step 5: Git Operations
**What happens:** The bot commits and pushes the changes.

**Actions:**
1. Creates a new branch: `groot/TECH-XXXX`
2. Commits with message: `feat: address TECH-XXXX`
3. Pushes to GitHub

---

### Step 6: Pull Request Creation
**What happens:** The workflow uses `peter-evans/create-pull-request` action.

**PR Details:**
- **Title**: `[TECH-XXXX] Fix time format in Mobile View`
- **Body**: Includes region, scope, and a link to the Jira ticket
- **Base Branch**: The original branch (e.g., `sg-staging`)

---

### Step 7: Jira Integration
**What happens:** The bot updates Jira.

**Actions:**
1. **Posts a comment** with the PR link.
2. **Transitions the ticket** through:
   - `Shortlisted` → `Dev In Progress` (ID: 121)
   - `Dev In Progress` → `Developer Testing` (ID: 131)
   - `Developer Testing` → `PR Raised` (ID: 141)

---

### Step 8: Human Review
**What happens:** You (or your team) review the PR.

**Options:**
- **Approve & Merge**: The code goes live.
- **Request Changes**: Groot can be re-triggered by updating the Jira ticket.

---

## Visual Diagram
See `FLOW_DIAGRAM.mmd` for the Mermaid flowchart.

## Key Benefits
✅ **Zero Manual Coding**: Groot writes the code for you.  
✅ **Context-Aware**: Finds and reads the right files automatically.  
✅ **Jira-Native**: Updates ticket status without you lifting a finger.  
✅ **24/7 Availability**: Runs on a dedicated cloud server.
