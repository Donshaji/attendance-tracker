# How to Run CybLogger

## Prerequisites

- Node.js 18 or later
- npm

## Install

From the project directory, install the dependencies:

```powershell
npm install
```

## Optional Firebase configuration

CybLogger runs without Firebase. To enable Firebase:

1. Copy `.env.example` to `.env.local`.
2. Add the Firebase web app values from Firebase Console under **Project settings > Your apps**.
3. Restart the development server after changing environment variables.

The minimum required Firebase values are:

- `VITE_FIREBASE_API_KEY`
- `VITE_FIREBASE_PROJECT_ID`
- `VITE_FIREBASE_APP_ID`

When these variables are absent, the app uses `src/testdb/employee.json` for test
lookups. The file contains a sample `EMP001`, `EMP002`, and `EMP003` set:

```json
[
  {
    "id": "EMP001",
    "name": "Alex Johnson",
    "department": "Engineering",
    "active": true
  }
]
```

Add or edit employees in this JSON file when no Firebase credentials are provided.
Each employee can include a `cardUid` value for RFID/NFC or keyboard-wedge
scanner lookup. Fingerprint terminal integrations may send the employee ID or
card UID through a HID/keyboard reader. CybLogger has no employee ID text field.

## Start the development server

```powershell
npm run dev
```

Open the local address printed by Vite in a browser, usually `http://localhost:5173`.

## Build for production

```powershell
npm run build
```

To preview the production build locally:

```powershell
npm run preview
```
