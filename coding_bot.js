const { execSync } = require('child_process');
const fs = require('fs');
const https = require('https');

// Environment variables provided by GitHub Action
const JIRA_EMAIL = process.env.JIRA_EMAIL;
const JIRA_API_TOKEN = process.env.JIRA_API_TOKEN;
const JIRA_BASE_URL = process.env.JIRA_BASE_URL || 'https://drivelah.atlassian.net';
const ISSUE_KEY = process.env.ISSUE_KEY;
const REGION = process.env.REGION;
const SCOPE = process.env.SCOPE;

async function fetchJiraDetails(key) {
    const auth = Buffer.from(`${JIRA_EMAIL}:${JIRA_API_TOKEN}`).toString('base64');
    const url = `${JIRA_BASE_URL}/rest/api/3/issue/${key}?fields=summary,description,customfield_acceptance`;

    return new Promise((resolve, reject) => {
        https.get(url, { headers: { 'Authorization': `Basic ${auth}`, 'Accept': 'application/json' } }, (res) => {
            let body = '';
            res.on('data', (chunk) => body += chunk);
            res.on('end', () => {
                try {
                    resolve(JSON.parse(body));
                } catch (e) {
                    reject(new Error(`Failed to parse Jira response: ${body}`));
                }
            });
        }).on('error', reject);
    });
}

function callCodexCLI(prompt) {
    console.log("🌿 Invoking Codex CLI...");

    // Create a temporary file for the prompt to avoid shell length limits
    const promptPath = 'codex_prompt.txt';
    fs.writeFileSync(promptPath, prompt);

    const outputPath = 'groot_implementation.md';

    try {
        const command = `cat ${promptPath} | codex exec - -o ${outputPath} --dangerously-bypass-approvals-and-sandbox`;

        console.log(`Executing: ${command}`);
        execSync(command, { stdio: 'inherit' });

        if (fs.existsSync(outputPath)) {
            return fs.readFileSync(outputPath, 'utf8');
        } else {
            throw new Error("Codex finished but no output file was created.");
        }
    } catch (error) {
        console.error("Error calling Codex CLI:", error);
        throw error;
    } finally {
        if (fs.existsSync(promptPath)) fs.unlinkSync(promptPath);
    }
}

async function runGroot() {
    try {
        console.log(`🌿 I am Groot. Starting task for ${ISSUE_KEY}...`);

        if (!ISSUE_KEY) {
            throw new Error("ISSUE_KEY is missing from environment variables.");
        }

        const jiraData = await fetchJiraDetails(ISSUE_KEY);
        const summary = jiraData.fields.summary;

        let description = "No description provided";
        if (jiraData.fields.description) {
            if (typeof jiraData.fields.description === 'string') {
                description = jiraData.fields.description;
            } else if (jiraData.fields.description.content) {
                description = jiraData.fields.description.content
                    .map(block => block.content ? block.content.map(c => c.text).join('') : '')
                    .join('\n');
            }
        }

        const acceptance = jiraData.fields.customfield_acceptance || "No acceptance criteria specified";

        console.log(`Requirement: ${summary}`);

        const guidelines = fs.existsSync('agents.md') ? fs.readFileSync('agents.md', 'utf8') : 'Follow team coding standards.';


        // Step 1: Find relevant files using git grep
        const keywords = summary.split(' ')
            .filter(w => w.length > 3)
            .map(w => w.replace(/[^a-zA-Z0-9]/g, '')) // Clean punctuation
            .filter(w => w);

        let foundFiles = [];
        try {
            console.log(`🔎 Searching for files matching: ${keywords.join(', ')}`);
            // Simplified search: look for any file containing at least one keyword
            // We use 'git grep' to respect .gitignore
            const grepCommand = `git grep -lE "${keywords.join('|')}" -- src/`;
            const output = execSync(grepCommand, { encoding: 'utf8' });
            foundFiles = output.split('\n').filter(f => f).slice(0, 10); // Limit to top 10 files
            console.log(`📂 Found potential candidates:\n${foundFiles.join('\n')}`);
        } catch (e) {
            console.log("No specific file matches in src/. Running global scan...");
            try {
                const grepCommand = `git grep -lE "${keywords.join('|')}"`;
                const output = execSync(grepCommand, { encoding: 'utf8' });
                foundFiles = output.split('\n').filter(f => f).slice(0, 10);
            } catch (ex) {
                console.log("Global search also failed or found nothing.");
            }
        }

        // Add file context to the prompt
        let fileContext = "";
        if (foundFiles.length > 0) {
            const fileContents = foundFiles.slice(0, 5).map(f => {
                try {
                    return `FILE: ${f}\n\`\`\`\n${fs.readFileSync(f, 'utf8')}\n\`\`\``;
                } catch (e) { return `FILE: ${f} (Error reading)`; }
            }).join('\n\n');
            fileContext = `I have identified the following files that might be relevant. Use this context to generate the solution:\n\n${fileContents}`;
        }

        const prompt = `
TASK: ${summary}
ISSUE: ${ISSUE_KEY}
REGION: ${REGION}
SCOPE: ${SCOPE}

DESCRIPTION:
${description}

ACCEPTANCE CRITERIA:
${acceptance}

GUIDELINES:
${guidelines}

CONTEXT:
${fileContext}

GOAL: 
Implement the changes directly in the codebase. 
After implementing the changes, provide a concise summary of what you did.

INSTRUCTIONS:
1. Analyze the identified files (and any others you deem necessary).
2. Modify the code to meet the requirements.
3. Ensure the code is clean and follows the project guidelines.
4. Your final output should be a summary of the changes made.
`;

        // Pass found files as arguments to Codex explicitly
        const result = callCodexCLI(prompt, foundFiles);

        console.log("🌿 Groot has completed the implementation.");
        console.log("Summary of changes:\n", result);

    } catch (error) {
        console.error("Groot encountered an error:", error);
        process.exit(1);
    }
}

runGroot();
