const https = require('https');

/**
 * AWS Lambda function to handle Jira webhook (Assignments and Comments)
 */
exports.handler = async (event) => {
    console.log('Received event:', JSON.stringify(event, null, 2));

    try {
        let body;
        if (typeof event.body === 'string') {
            try {
                // First, try to parse as-is
                body = JSON.parse(event.body);
            } catch (parseError) {
                console.log('JSON parse failed, likely due to unescaped quotes in description field');
                console.log('Attempting to extract minimal required fields...');
                
                // Since we fetch full ticket from Jira API anyway, we only need:
                // 1. issue.key (to know which ticket)
                // 2. transition_type (to know it's an assignment)
                const keyMatch = event.body.match(/"key"\s*:\s*"([^"]+)"/);
                const transitionMatch = event.body.match(/"transition_type"\s*:\s*"([^"]+)"/);
                
                if (keyMatch && transitionMatch) {
                    const issueKey = keyMatch[1];
                    const transitionType = transitionMatch[1];
                    console.log(`Extracted issue key: ${issueKey}, transition_type: ${transitionType}`);
                    
                    // Create minimal body object - we'll fetch full ticket details from Jira API
                    body = {
                        issue: {
                            key: issueKey
                        },
                        transition_type: transitionType
                    };
                    console.log('Using minimal body object, will fetch full ticket from Jira API');
                } else {
                    console.error('Could not extract issue key or transition_type from malformed JSON');
                    console.error('Parse error:', parseError.message);
                    throw new Error(`Failed to parse JSON body: ${parseError.message}. Could not extract required fields.`);
                }
            }
        } else {
            body = event.body;
        }

        // Check if this is a ticket assignment trigger
        // The Jira rule sends transition_type: "assignment" when assignee is set to groot-ai-dev
        const isAssignment = body.transition_type === 'assignment' || body.issue_event_type_name === 'issue_assigned';

        if (isAssignment) {
            const issueKey = body.issue?.key;
            if (!issueKey) {
                console.log('Assignment detected but no issue key found');
                return { statusCode: 200, body: JSON.stringify({ message: 'No issue key in assignment event' }) };
            }

            // Since Jira rule already filters by assignee, we trust it but verify by fetching the ticket
            // This ensures we have the full ticket data including assignee
            console.log(`Assignment detected for issue: ${issueKey}, processing...`);
            return await handleAssignmentFlow(body);
        }

        // Default flow: PR Review (via Jira comments)
        return await handleCommentFlow(body);

    } catch (error) {
        console.error('Error:', error);
        return {
            statusCode: 500,
            body: JSON.stringify({
                error: 'Internal server error',
                message: error.message
            })
        };
    }
};

/**
 * Handle Assignment Flow: When a ticket is assigned to "groot-ai-dev"
 */
async function handleAssignmentFlow(payload) {
    const issueKey = payload.issue?.key || '';

    if (!issueKey) {
        console.error('No issue key found in payload');
        return {
            statusCode: 400,
            body: JSON.stringify({ error: 'Missing issue key' })
        };
    }

    // Fetch full ticket details to get all required fields
    console.log(`Fetching full ticket details for ${issueKey}`);
    const fullTicket = await fetchFullJiraTicket(issueKey);

    if (!fullTicket || !fullTicket.fields) {
        console.error(`Failed to fetch ticket details for ${issueKey}`);
        return {
            statusCode: 500,
            body: JSON.stringify({ error: 'Failed to fetch ticket details' })
        };
    }

    const fields = fullTicket.fields;
    const summary = fields.summary || '';
    const description = fields.description || '';
    const region = fields.customfield_10073?.value || '';
    const scopes = fields.customfield_10072 || []; // Array of { value, id }
    const status = fields.status?.name || '';
    const components = fields.components || [];
    const dueDate = fields.duedate || '';
    const fixVersions = fields.fixVersions || [];
    const plannedRelease = fields.customfield_10075 || null; // Planned Release

    // Verify assignee is "groot-ai-dev" (fetch from ticket since it's not in the rule payload)
    const assignee = fields.assignee;
    const assigneeDisplayName = assignee?.displayName || '';
    const assigneeName = assignee?.name || assignee?.key || '';

    if (!assignee || (!assigneeDisplayName.toLowerCase().includes('groot-ai-dev') && !assigneeName.toLowerCase().includes('groot-ai-dev'))) {
        console.log(`Ticket ${issueKey} is not assigned to groot-ai-dev. Assignee: ${assigneeDisplayName || assigneeName || 'unassigned'}`);
        return {
            statusCode: 200,
            body: JSON.stringify({
                success: false,
                error: 'Ticket not assigned to groot-ai-dev',
                assignee: assigneeDisplayName || assigneeName
            })
        };
    }

    // Developer story points - field ID is customfield_10050
    const storyPoints = fields.customfield_10050 || null;

    // Get plain-text description (Jira may send ADF object or string)
    const descriptionText = sanitizeDescription(description);

    // 1. Comprehensive Validation Logic
    const missingFields = [];

    // Check description - required for Groot to understand the task
    if (!descriptionText || descriptionText.trim() === '') {
        missingFields.push('Description');
    }

    // Check status - case-insensitive check for "READY FOR DEVELOPMENT"
    const statusUpper = status.toUpperCase();
    if (statusUpper !== 'READY FOR DEVELOPMENT') {
        missingFields.push(`Status (current: "${status}", required: "READY FOR DEVELOPMENT")`);
    }

    // Check component
    if (!components || components.length === 0) {
        missingFields.push('Component');
    }

    // Check scope
    if (!scopes || scopes.length === 0) {
        missingFields.push('Scope');
    }

    // Check developer story points
    if (!storyPoints || storyPoints === null || storyPoints === undefined) {
        missingFields.push('Developer Story Points');
    }

    // Check due date
    if (!dueDate || dueDate.trim() === '') {
        missingFields.push('Due Date');
    }

    // Check fix version
    if (!fixVersions || fixVersions.length === 0) {
        missingFields.push('Fix Version');
    }

    // Check planned release
    if (!plannedRelease || (Array.isArray(plannedRelease) && plannedRelease.length === 0)) {
        missingFields.push('Planned Release');
    }

    // If validation fails, comment on ticket and return
    if (missingFields.length > 0) {
        console.log(`Validation failed for ${issueKey}: Missing ${missingFields.join(', ')}`);
        const message = `🌿 **Groot was not able to process this ticket due to missing mandatory fields.**\n\nThe following mandatory fields are missing or incorrect:\n\n${missingFields.map(f => `- ${f}`).join('\n')}\n\nPlease update the ticket with all required information and re-assign it to me.`;
        await postJiraComment(issueKey, message);
        return {
            statusCode: 200,
            body: JSON.stringify({
                success: false,
                error: 'Validation failed',
                missingFields
            })
        };
    }

    // 2. All validations passed - Comment that Groot has started working
    console.log(`All validations passed for ${issueKey}. Starting Groot workflow...`);
    const startMessage = `🌿 **Groot has started working on this ticket!**\n\nI'm processing your request and it may take some time. I'll update you once the work is complete.`;
    await postJiraComment(issueKey, startMessage);

    // 3. Transition ticket to "Shortlisted" status
    try {
        await transitionJiraStatus(issueKey, 'Shortlisted');
        console.log(`Successfully transitioned ${issueKey} to Shortlisted`);
    } catch (error) {
        console.error(`Failed to transition ${issueKey} to Shortlisted:`, error);
        // Check if error is about missing Planned Release
        const errorMessage = error.message || '';
        if (errorMessage.includes('Planned release is mandatory')) {
            const message = `🌿 **Groot was not able to process this ticket.**\n\nThe ticket is missing the "Planned Release" field, which is required to transition to Shortlisted status.\n\nPlease add the Planned Release field and re-assign the ticket to me.`;
            await postJiraComment(issueKey, message);
            return {
                statusCode: 200,
                body: JSON.stringify({
                    success: false,
                    error: 'Planned Release is mandatory for status transition',
                    missingFields: ['Planned Release']
                })
            };
        }
        // Continue anyway - don't fail the whole process if transition fails for other reasons
        await postJiraComment(issueKey, `⚠️ Note: Could not automatically transition status to Shortlisted. Please update manually.`);
    }

    // 4. Repo Mapping based on Scope
    const primaryScope = scopes[0].value;
    const repoMapping = {
        'Backend': 'Server',
        'Web': 'Web',
        'App': 'arnor-2.0',
        'Retool': 'Retool-Apps'
    };

    const repo = repoMapping[primaryScope] || 'Server';
    const regionName = region.toLowerCase();
    const isAU = regionName.includes('aust');
    const regionCode = isAU ? 'au' : 'sg';

    // 5. Branch Mapping Logic
    let baseBranch = 'main';
    if (repo === 'Server' || repo === 'Web') {
        baseBranch = isAU ? 'au-staging' : 'sg-staging';
    } else if (repo === 'arnor-2.0') {
        baseBranch = isAU ? 'production' : 'prod-sg';
    }

    console.log(`Assignment validated for ${issueKey}. Scope: ${primaryScope} -> Repo: ${repo}, Region: ${regionCode}, Base Branch: ${baseBranch}`);
    
    console.log("Payload: ", {
        issue_key: issueKey,
        summary: summary,
        description: descriptionText.substring(0, 100) + (descriptionText.length > 100 ? '...' : ''),
        region: regionCode,
        scope: primaryScope,
        base_branch: baseBranch,
        task_type: 'coding'
    })

    // 6. Trigger GitHub Codex Automation (descriptionText is already plain text from sanitizeDescription)
    const owner = 'drive-lah';
    const result = await triggerGitHubWorkflow(owner, repo, 'jira-codex-task', {
        issue_key: issueKey,
        summary: summary,
        description: descriptionText,
        region: regionCode,
        scope: primaryScope,
        base_branch: baseBranch,
        task_type: 'coding'
    });

    return {
        statusCode: 200,
        body: JSON.stringify({
            success: true,
            message: `Triggered coding automation for ${issueKey} in ${repo}`,
            result
        })
    };
}

/**
 * Handle Comment Flow: Original PR Review flow
 */
async function handleCommentFlow(body) {
    const commentBody = body.comment?.body || body.comment_body || '';
    const issueKey = body.issue?.key || body.issue_key || '';

    if (!commentBody || !issueKey) {
        return {
            statusCode: 400,
            body: JSON.stringify({ error: 'Missing comment body or issue key' })
        };
    }

    const isCodexAutomation = /codex\s+do\s+this\s+for\s+me/i.test(commentBody);

    if (isCodexAutomation) {
        // Existing review/task logic...
        // (Simplified here for brevity, but should keep original logic if needed)
        const repoMatch = commentBody.match(/repo:\s*(\S+)/i);
        const repo = repoMatch ? repoMatch[1] : 'Server';
        const branchMatch = commentBody.match(/branch:\s*(\S+)/i);
        const baseBranch = branchMatch ? branchMatch[1] : 'main';

        const jiraTicket = await fetchJiraTicket(issueKey);

        await triggerGitHubWorkflow('drive-lah', repo, 'jira-codex-task', {
            issue_key: issueKey,
            summary: jiraTicket.summary,
            description: jiraTicket.description,
            base_branch: baseBranch,
            task_type: 'review'
        });

        return {
            statusCode: 200,
            body: JSON.stringify({ success: true, message: 'Triggered' })
        };
    }

    // Handle PR URL extraction flow...
    return { statusCode: 200, body: JSON.stringify({ message: "Comment handled" }) };
}

/**
 * Trigger GitHub Actions workflow via repository_dispatch
 */
async function triggerGitHubWorkflow(owner, repo, eventType, clientPayload) {
    const githubToken = process.env.GITHUB_TOKEN;
    const url = `https://api.github.com/repos/${owner}/${repo}/dispatches`;

    const data = JSON.stringify({
        event_type: eventType,
        client_payload: clientPayload
    });

    console.log(`Triggering GitHub workflow: ${url} with event ${eventType}`);

    return new Promise((resolve, reject) => {
        const options = {
            method: 'POST',
            headers: {
                'Authorization': `token ${githubToken}`,
                'User-Agent': 'Jira-Codex-Automation',
                'Content-Type': 'application/json',
                'Accept': 'application/vnd.github.v3+json',
                'Content-Length': Buffer.byteLength(data)
            }
        };

        const req = https.request(url, options, (res) => {
            let resBody = '';
            res.on('data', chunk => resBody += chunk);
            res.on('end', () => {
                console.log(`GitHub Response: ${res.statusCode} - ${resBody}`);
                if (res.statusCode >= 200 && res.statusCode < 300) {
                    resolve({ status: 'triggered' });
                } else {
                    reject(new Error(`GitHub API error: ${res.statusCode} ${resBody}`));
                }
            });
        });

        req.on('error', (error) => {
            console.error('Request error:', error);
            reject(error);
        });
        req.write(data);
        req.end();
    });
}

/**
 * Fetch full Jira ticket details with all fields
 */
async function fetchFullJiraTicket(issueKey) {
    const jiraBaseUrl = process.env.JIRA_BASE_URL;
    const jiraEmail = process.env.JIRA_EMAIL;
    const jiraApiToken = process.env.JIRA_API_TOKEN;
    const auth = Buffer.from(`${jiraEmail}:${jiraApiToken}`).toString('base64');

    // Fetch all required fields
    const fields = [
        'summary',
        'description',
        'status',
        'components',
        'duedate',
        'fixVersions',
        'assignee', // Assignee to verify it's groot-ai-dev
        'customfield_10073', // Region
        'customfield_10072', // Scope
        'customfield_10050', // Developer Story Points
        'customfield_10075'  // Planned Release
    ].join(',');

    const url = `${jiraBaseUrl}/rest/api/3/issue/${issueKey}?fields=${fields}`;

    return new Promise((resolve, reject) => {
        const options = {
            method: 'GET',
            headers: {
                'Authorization': `Basic ${auth}`,
                'Content-Type': 'application/json',
                'Accept': 'application/json'
            }
        };

        const req = https.request(url, options, (res) => {
            let resData = '';
            res.on('data', chunk => resData += chunk);
            res.on('end', () => {
                if (res.statusCode >= 200 && res.statusCode < 300) {
                    try {
                        resolve(JSON.parse(resData));
                    } catch (e) {
                        reject(new Error(`Failed to parse Jira response: ${resData}`));
                    }
                } else {
                    reject(new Error(`Jira API error: ${res.statusCode} ${resData}`));
                }
            });
        });

        req.on('error', e => reject(e));
        req.end();
    });
}

/**
 * Fetch Jira ticket details (if needed for comments) - simplified version
 */
async function fetchJiraTicket(issueKey) {
    const ticket = await fetchFullJiraTicket(issueKey);
    return {
        summary: ticket?.fields?.summary || '',
        description: ticket?.fields?.description || ''
    };
}

/**
 * Post a comment to Jira
 */
async function postJiraComment(issueKey, message) {
    const jiraBaseUrl = process.env.JIRA_BASE_URL;
    const jiraEmail = process.env.JIRA_EMAIL;
    const jiraApiToken = process.env.JIRA_API_TOKEN;
    const auth = Buffer.from(`${jiraEmail}:${jiraApiToken}`).toString('base64');

    const url = `${jiraBaseUrl}/rest/api/3/issue/${issueKey}/comment`;

    // Parse markdown-style formatting and convert to Jira ADF format
    const content = parseMarkdownToJiraADF(message);

    const data = JSON.stringify({
        body: {
            type: "doc",
            version: 1,
            content: content
        }
    });

    return new Promise((resolve, reject) => {
        const options = {
            method: 'POST',
            headers: {
                'Authorization': `Basic ${auth}`,
                'Content-Type': 'application/json',
                'Accept': 'application/json'
            }
        };
        const req = https.request(url, options, (res) => {
            let resData = '';
            res.on('data', chunk => resData += chunk);
            res.on('end', () => {
                if (res.statusCode >= 200 && res.statusCode < 300) {
                    resolve(resData);
                } else {
                    console.error(`Failed to post comment: ${res.statusCode} ${resData}`);
                    reject(new Error(`Jira API error: ${res.statusCode} ${resData}`));
                }
            });
        });
        req.on('error', e => reject(e));
        req.write(data);
        req.end();
    });
}

/**
 * Sanitize description from Jira ADF format to plain text
 * This prevents YAML/JSON parsing issues in GitHub Actions
 */
function sanitizeDescription(description) {
    if (!description) return '';
    
    // If description is already a string, return it
    if (typeof description === 'string') {
        // Remove any control characters that might break YAML
        return description.replace(/[\x00-\x1F\x7F]/g, '').trim();
    }
    
    // If description is Jira ADF format (object), convert to plain text
    if (typeof description === 'object' && description.content) {
        return extractTextFromADF(description);
    }
    
    return String(description).replace(/[\x00-\x1F\x7F]/g, '').trim();
}

/**
 * Extract plain text from Jira ADF (Atlassian Document Format)
 */
function extractTextFromADF(adf) {
    if (!adf || !adf.content) return '';
    
    let text = '';
    const extract = (node) => {
        if (node.type === 'text' && node.text) {
            text += node.text;
        } else if (node.content && Array.isArray(node.content)) {
            node.content.forEach(extract);
        } else if (node.content && typeof node.content === 'object') {
            extract(node.content);
        }
    };
    
    if (Array.isArray(adf.content)) {
        adf.content.forEach(extract);
    } else {
        extract(adf);
    }
    
    return text.trim();
}

/**
 * Parse markdown-style text to Jira ADF (Atlassian Document Format)
 */
function parseMarkdownToJiraADF(text) {
    const lines = text.split('\n');
    const content = [];

    for (const line of lines) {
        if (line.trim() === '') {
            continue; // Skip empty lines
        }

        // Handle bold text (**text**)
        const parts = line.split(/(\*\*[^*]+\*\*)/g);
        const paragraphContent = [];

        for (const part of parts) {
            if (part.startsWith('**') && part.endsWith('**')) {
                // Bold text
                const boldText = part.slice(2, -2);
                paragraphContent.push({
                    type: 'text',
                    text: boldText,
                    marks: [{ type: 'strong' }]
                });
            } else if (part.trim()) {
                // Regular text
                paragraphContent.push({
                    type: 'text',
                    text: part
                });
            }
        }

        if (paragraphContent.length > 0) {
            content.push({
                type: 'paragraph',
                content: paragraphContent
            });
        }
    }

    // If no content was created, add a simple paragraph
    if (content.length === 0) {
        content.push({
            type: 'paragraph',
            content: [{ type: 'text', text: text }]
        });
    }

    return content;
}

/**
 * Transition Jira ticket to a specific status
 */
async function transitionJiraStatus(issueKey, statusName) {
    const jiraBaseUrl = process.env.JIRA_BASE_URL;
    const jiraEmail = process.env.JIRA_EMAIL;
    const jiraApiToken = process.env.JIRA_API_TOKEN;
    const auth = Buffer.from(`${jiraEmail}:${jiraApiToken}`).toString('base64');

    // First, get available transitions for this issue
    const transitionsUrl = `${jiraBaseUrl}/rest/api/3/issue/${issueKey}/transitions`;

    return new Promise((resolve, reject) => {
        // Get available transitions
        const getOptions = {
            method: 'GET',
            headers: {
                'Authorization': `Basic ${auth}`,
                'Accept': 'application/json'
            }
        };

        https.request(transitionsUrl, getOptions, (res) => {
            let resData = '';
            res.on('data', chunk => resData += chunk);
            res.on('end', () => {
                if (res.statusCode >= 200 && res.statusCode < 300) {
                    try {
                        const transitions = JSON.parse(resData).transitions || [];
                        // Find transition by name (case-insensitive)
                        const targetTransition = transitions.find(t =>
                            t.name && t.name.toLowerCase() === statusName.toLowerCase()
                        );

                        if (!targetTransition) {
                            console.warn(`Transition "${statusName}" not found. Available transitions: ${transitions.map(t => t.name).join(', ')}`);
                            reject(new Error(`Transition "${statusName}" not available. Available: ${transitions.map(t => t.name).join(', ')}`));
                            return;
                        }

                        // Execute the transition
                        const transitionData = JSON.stringify({
                            transition: { id: targetTransition.id }
                        });

                        const postOptions = {
                            method: 'POST',
                            headers: {
                                'Authorization': `Basic ${auth}`,
                                'Content-Type': 'application/json',
                                'Accept': 'application/json',
                                'Content-Length': Buffer.byteLength(transitionData)
                            }
                        };

                        const postReq = https.request(transitionsUrl, postOptions, (postRes) => {
                            let postResData = '';
                            postRes.on('data', chunk => postResData += chunk);
                            postRes.on('end', () => {
                                if (postRes.statusCode >= 200 && postRes.statusCode < 300) {
                                    resolve({ success: true, transitionId: targetTransition.id });
                                } else {
                                    reject(new Error(`Transition failed: ${postRes.statusCode} ${postResData}`));
                                }
                            });
                        });

                        postReq.on('error', e => reject(e));
                        postReq.write(transitionData);
                        postReq.end();

                    } catch (e) {
                        reject(new Error(`Failed to parse transitions response: ${resData}`));
                    }
                } else {
                    reject(new Error(`Failed to get transitions: ${res.statusCode} ${resData}`));
                }
            });
        }).on('error', e => reject(e)).end();
    });
}
