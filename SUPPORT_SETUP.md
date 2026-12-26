# Telegram support bot

The bot uses the existing `BOT_TOKEN` and `SUPPORT_GROUP_ID` values in `.env`. Add a private group ID (usually a negative number beginning with `-100`) as `SUPPORT_GROUP_ID` if it is not already set. The bot must be a member of that group and have permission to read and send messages.

`ADMIN_KEY` protects the support dashboard and was generated in the local `.env`. Open `/admin?key=<ADMIN_KEY>` on the bot server to view tickets. Keep the key private. The dashboard supports searching tickets, viewing conversation history, filtering by status, and reviewing ticket and agent counts.

The bot writes ticket and message history to `data/support.json`. That directory is ignored by Git. Set `SUPPORT_DB_PATH` to move the file.

In the support group, agents reply directly to a copied user message. Available commands are:

- `/close <ticket number>`
- `/assign <ticket number> @username`
- `/history @username`

Working hours default to 09:00–17:00 Monday through Friday in `Africa/Lagos`. Configure them with `SUPPORT_TIMEZONE`, `SUPPORT_HOURS_START`, and `SUPPORT_HOURS_END`. The bot sends the requested 24-hour notice once on the first user message in a ticket received outside those hours.

Run the bot with `npm start`.
