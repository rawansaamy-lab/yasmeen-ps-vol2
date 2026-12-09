# Security Specification — PlayStation Cafe El Yasmeen

## 1. Data Invariants
1. **Unauthenticated & Unverified Denial**: No read or write is permitted without `request.auth != null && request.auth.token.email_verified == true`.
2. **RBAC Isolation**: Only the bootstrapped manager (`rawansaamy@gmail.com`) or users explicitly registered with an active `UserProfile` (via a manager-created `StaffInvite`) can access operational cafe data.
3. **Privilege Escalation Prevention**: A non-manager user cannot create or modify their own `UserProfile` with `role: 'manager'` unless a valid `StaffInvite` exists for their email with `role: 'manager'`, and users cannot self-promote `role` or `active` on update.
4. **Manager-Only Destructive & Financial Config Actions**: Only `isManager()` can modify `/settings/general` pricing/hours, delete stations, add/remove staff invites, delete employees, or cancel invoices. (Note: `nextInvoiceSeq` on `/settings/general` may be incremented by +1 by active staff during checkout via a strict action branch!).
5. **Terminal State Locking**: Closed shifts (`status == 'closed'`) and cancelled invoices (`status == 'cancelled'`) cannot be reopened or modified by staff (only `isManager()` override if needed, or permanently locked).
6. **Temporal & Identity Integrity**: `createdAt == request.time`, `updatedAt == request.time`, and `createdByUid == request.auth.uid` / `openedByUid == request.auth.uid`.
7. **ID & Size Bounds**: Every document ID matches `^[a-zA-Z0-9_\-]+$` (`<= 128` chars), and every string and array (`extras.size() <= 30`) is strictly bounded.

## 2. The "Dirty Dozen" Payloads (Expected: PERMISSION_DENIED)
1. **Unauthenticated read on `/stations/ps1`** -> Denied (`request.auth == null`).
2. **Unverified email token write to `/invoices/inv_1`** -> Denied (`email_verified == false`).
3. **Self-promotion in `/users/{uid}`**: Staff sets `role: 'manager'` on create without invite -> Denied.
4. **Update-gap role escalation in `/users/{uid}`**: Staff updates `role: 'manager'` -> Denied (`affectedKeys` guard).
5. **Shadow field injection on `/invoices/inv_1`**: Adding `isVerified: true` -> Denied (`hasOnly` guard).
6. **Negative price in `/settings/general`**: Setting `singleRate: -10` -> Denied (`singleRate >= 0`).
7. **Staff deleting a station `/stations/ps1`** -> Denied (`isManager()` required).
8. **Staff updating `singleRate` in `/settings/general`** -> Denied (staff can only increment `nextInvoiceSeq` by 1).
9. **Spoofed `createdByUid` in `/expenses/exp_1`** -> Denied (`createdByUid == request.auth.uid`).
10. **Client-forged `createdAt` timestamp on `/activity_logs/log_1`** -> Denied (`createdAt == request.time`).
11. **Oversized 10KB `customerName` in `/invoices/inv_1`** -> Denied (`size() <= 80`).
12. **Reopening a closed shift `/shifts/shift_1` by staff** -> Denied (terminal state lock).
