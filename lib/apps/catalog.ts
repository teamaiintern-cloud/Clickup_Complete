export type WorksWith = "Brain" | "Super Agents" | "Automations" | "Search" | "Commands";

export type CatalogApp = {
  key: string;
  name: string;
  description: string;
  category: string;
  worksWith: WorksWith[];
};

const W = {
  brain: ["Brain", "Search"] as WorksWith[],
  auto: ["Automations", "Commands"] as WorksWith[],
  agents: ["Super Agents", "Brain"] as WorksWith[],
  commands: ["Commands"] as WorksWith[],
  all: ["Brain", "Super Agents", "Automations", "Search", "Commands"] as WorksWith[],
};

function app(category: string, name: string, description: string, worksWith: WorksWith[] = W.all): CatalogApp {
  return { key: name.toLowerCase().replace(/[^a-z0-9]+/g, "-"), name, description, category, worksWith };
}

export const APP_CATEGORIES = [
  "Featured",
  "Analytics",
  "Calendars",
  "Cloud Storage",
  "Communication",
  "CRM",
  "Customer Support",
  "Design",
  "Development",
  "Email",
  "Finance",
  "Knowledge Base",
  "Notetakers",
  "Social",
  "Time Tracking",
  "Custom MCP",
  "ClickApps",
] as const;

export const WORKS_WITH: WorksWith[] = ["Brain", "Super Agents", "Automations", "Search", "Commands"];

export const APP_CATALOG: CatalogApp[] = [
  app("Featured", "Dropbox", "Store files from tasks in a Dropbox folder.", W.brain),
  app("Featured", "Figma", "Open design files from a task.", W.agents),
  app("Featured", "GitHub", "Link pull requests and commits.", W.auto),
  app("Featured", "Gmail", "Turn email into tasks.", W.all),
  app("Featured", "Google Calendar", "Show meetings next to tasks.", W.auto),
  app("Featured", "Google Drive", "Attach Drive files to tasks.", W.brain),
  app("Featured", "Microsoft Teams", "Post task updates to a channel.", W.auto),
  app("Featured", "Outlook Calendar", "Sync Outlook events.", W.auto),
  app("Featured", "Outlook Mail", "Create tasks from Outlook mail.", W.all),
  app("Featured", "Salesforce", "Open the related opportunity.", W.agents),
  app("Featured", "Slack", "Send task notifications to Slack.", W.auto),
  app("Featured", "Zoom", "Attach a meeting link.", W.auto),
  app("Analytics", "Amplitude", "Read product analytics beside a goal."),
  app("Analytics", "ClickHouse", "Query warehouse metrics."),
  app("Analytics", "Google Analytics", "Show traffic next to a campaign task."),
  app("Analytics", "Mixpanel", "See product events for a feature."),
  app("Analytics", "Tableau", "Pin a dashboard card."),
  app("Calendars", "Google Calendar", "Show meetings next to tasks.", W.auto),
  app("Calendars", "Outlook Calendar", "Sync Outlook events.", W.auto),
  app("Calendars", "Apple Calendar", "Show Apple Calendar events.", W.auto),
  app("Calendars", "Calendly", "Book time from a task.", W.commands),
  app("Cloud Storage", "Dropbox", "Store files from tasks in a Dropbox folder.", W.brain),
  app("Cloud Storage", "Google Drive", "Attach Drive files to tasks.", W.brain),
  app("Cloud Storage", "OneDrive", "Attach OneDrive files."),
  app("Cloud Storage", "Box", "Attach Box files."),
  app("Cloud Storage", "SharePoint", "Attach SharePoint documents."),
  app("Communication", "Slack", "Send task notifications to Slack.", W.auto),
  app("Communication", "Microsoft Teams", "Post task updates to a channel.", W.auto),
  app("Communication", "Discord", "Post updates to a Discord channel."),
  app("Communication", "Zoom", "Attach a meeting link.", W.auto),
  app("Communication", "Google Meet", "Add a Meet link to a task."),
  app("CRM", "Salesforce", "Open the related opportunity.", W.agents),
  app("CRM", "HubSpot", "Open the related deal."),
  app("CRM", "Pipedrive", "Open the related deal."),
  app("Customer Support", "Zendesk", "Create a task from a ticket."),
  app("Customer Support", "Intercom", "Create a task from a conversation."),
  app("Customer Support", "Freshdesk", "Create a task from a ticket."),
  app("Design", "Figma", "Open design files from a task.", W.agents),
  app("Design", "Canva", "Attach a Canva design."),
  app("Design", "Miro", "Embed a Miro board."),
  app("Design", "Adobe", "Attach an Adobe file."),
  app("Development", "GitHub", "Link pull requests and commits.", W.auto),
  app("Development", "GitLab", "Link merge requests."),
  app("Development", "Bitbucket", "Link pull requests."),
  app("Development", "Jira", "Mirror an issue status."),
  app("Development", "Sentry", "Open the related error."),
  app("Email", "Gmail", "Turn email into tasks.", W.all),
  app("Email", "Outlook Mail", "Create tasks from Outlook mail.", W.all),
  app("Finance", "QuickBooks", "Attach an invoice reference."),
  app("Finance", "Xero", "Attach an invoice reference."),
  app("Finance", "Stripe", "Attach a payment reference."),
  app("Knowledge Base", "Notion", "Link a Notion page."),
  app("Knowledge Base", "Confluence", "Link a Confluence page."),
  app("Notetakers", "Fireflies", "Attach meeting notes."),
  app("Notetakers", "Otter", "Attach a transcript."),
  app("Notetakers", "Fathom", "Attach a meeting summary."),
  app("Social", "LinkedIn", "Save a campaign link."),
  app("Social", "X", "Save a post link."),
  app("Social", "Facebook", "Save a campaign link."),
  app("Time Tracking", "Toggl", "Compare a timer with Toggl."),
  app("Time Tracking", "Harvest", "Compare a timer with Harvest."),
  app("Time Tracking", "Clockify", "Compare a timer with Clockify."),
  app("ClickApps", "Time Tracking", "Track time on tasks.", ["Commands"]),
  app("ClickApps", "Sprints", "Plan work in sprints.", ["Automations"]),
  app("ClickApps", "Priorities", "Show priority on tasks.", ["Search"]),
  app("ClickApps", "Tags", "Label tasks with tags.", ["Search"]),
  app("ClickApps", "Custom Fields", "Add fields to a list.", ["Search"]),
  app("ClickApps", "Multiple Assignees", "Assign more than one person.", ["Commands"]),
  app("ClickApps", "Milestones", "Mark a task as a milestone.", ["Brain"]),
  app("ClickApps", "Email to Task", "Save a mailbox address for tasks.", ["Automations"]),
];

export function appsInCategory(category: string): CatalogApp[] {
  return APP_CATALOG.filter((item) => item.category === category);
}
