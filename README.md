# Bol Ke Likho

Voice-first credit ledger for small shopkeepers (hackathon MVP).

## Run
Needs Node.js 18+ and MySQL 8.0.16+.

1. `mysql -u root -p < database/schema.sql` (Windows: run this in Command Prompt, not PowerShell)
2. `cd backend`
3. `npm install`
4. Copy `.env.example` to `.env` and set the database password
5. `npm test`, then `npm start`
6. Open http://localhost:5000 in Chrome

## Demo script
1. Customers tab: add Ahmed with a phone number and tick SMS consent (required for reminders).
2. `Ahmed ne 5000 rupay udhaar liye` → Confirm.
3. `Ahmed kal 2000 rupay dega` → Confirm. Balance stays 5,000.
4. Waade tab → SMS reminder → Approve (demo). Status shows SIMULATED.
5. Ask `Ahmed ka kitna baqaya hai?`
6. `Ahmed ne 2000 rupay wapas kar diye` → choose the promise under "Wade par lagayein" → Confirm.

Quiet hours default to 21:00–09:00 and block sending. If you rehearse at night, change them in the Reminders tab
(setting both to the same time turns them off).

## Limits
- SMS is demo only. No message is sent.
- No login. The server listens on this computer only.
- Voice needs browser support and usually internet.
- Offline: credit and payment entries for existing customers only. No offline promises, new customers or assistant.
- Amounts must be typed in digits. Promise dates: aaj, kal, parson (editable on the confirm screen).
- All records are real records you enter; no sample data is included.

## Layout
This uses fewer files than the original brief: one HTML page with tabs, one script, and routes in `server.js`.
