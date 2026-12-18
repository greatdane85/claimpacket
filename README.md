# ClaimPacket

ClaimPacket is a property inspection and claim-handoff workspace for roofing and restoration contractors, homeowners, licensed public adjusters, independent appraisers, and property insurance attorneys in Texas, Florida, Mississippi, Louisiana, and Alabama.

It stores the contractor’s field facts and imported reports. The homeowner decides whether anyone else may see the packet. Professionals only see a file after that person grants read-only access.

The software is a flat subscription. It does not charge a per-claim fee, take a commission, or set a public adjuster’s fee.

## Run

Node.js 22 or newer.

```bash
npm install
npm start
```

Open the URL printed in the terminal (port 8787 by default). `npm start` builds the interface and serves it with the API. The database is created at `data/claimpacket.sqlite` and seeded with four sample packets.

`npm test` runs the end-to-end checks against a temporary database.

## Demo identity

There is no password screen. A role switcher at the top of every page moves between Contractor, Homeowner, Public Adjuster, Independent Appraiser, and Property Attorney. The name next to it is what the activity log records.

If the host injects `window.__GROK_APP_IDENTITY__` with a `name` or `email`, the bar shows that signed-in person. The app does not replace that with its own login.

Sample packets and directory cards are labeled **Sample**. They are not real claims, licenses, or referrals.

## What each role can do

- **Contractor.** Create a packet, complete the field checklist, attach photos, and import EagleView, Hover, Roofr, storm, estimate, and carrier files. Mark the file Inspection or Homeowner Packet Ready. Share the homeowner link and the drop-in address (`packet-<id>@docs.claimpacket.com`).
- **Homeowner.** Read the findings and a neutral, state-aware description of a public adjuster, an independent appraiser, and a property insurance attorney. Invite someone by email, or grant read-only access from the sample directory. The app does not choose a path.
- **Public adjuster, appraiser, attorney.** See only packets the homeowner granted to that role. Upload the documents for that role and move the milestone to In Review or Resolved. An appraiser confirms a disinterested attestation before accepting access.

## State notes shown in the product

- **Alabama.** The public adjuster option is omitted. The screen states that Alabama does not license public adjusters, citing Ala. Code § 34-3-6.
- **Louisiana.** The public adjuster option includes the statutory note that percentage and contingency fees are prohibited and that fees are limited to flat or hourly under La. R.S. 22:1703.
- **Florida.** Lawyer listings carry a flat directory notice consistent with Florida Bar Rule 4-7.22: no endorsement, unaffiliated sample firms, and at least four listings.

## CRM bridge

The CRM bridge page (contractor role) includes:

- `POST /api/webhooks/crm/packet` with copyable cURL, Zapier, and Make examples. Repeating the same `crm_source` and `crm_job_id` returns the original packet.
- An outbound webhook URL and a test button. Milestone changes POST back when outbound delivery is on.
- Install steps for the Manifest V3 sidebar in [`extension/`](extension/).

Load that folder in Chrome at `chrome://extensions` with Developer mode, then Load unpacked. Set the panel’s app URL to this server.

## Print and export

Each packet has a printable summary and a JSON manifest at `/api/packets/:id/manifest.json` for dropping the file back into a CRM.
