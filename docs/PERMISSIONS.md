# Permissions

Roles: `ADMIN`, `INVENTORY_MANAGER`, `SALES`. Enforced in server actions and pages. The proxy only checks that a session cookie exists.

| Action                   | ADMIN | INVENTORY_MANAGER | SALES |
| ------------------------ | ----- | ----------------- | ----- |
| `dashboard.read`         | Y     | Y                 | Y     |
| `units.read`             | Y     | Y                 | Y     |
| `units.manage`           | Y     | Y                 | N     |
| `units.change_status`    | Y     | Y                 | Y     |
| `units.sell`             | Y     | Y                 | Y     |
| `units.reverse_sale`     | Y     | N                 | N     |
| `sales.correct_imported` | Y     | Y                 | Y     |
| `units.update_rate`      | Y     | Y                 | N     |
| `units.import`           | Y     | Y                 | N     |
| `units.export`           | Y     | Y                 | N     |
| `data.export`            | Y     | N                 | N     |
| `structure.read`         | Y     | Y                 | Y     |
| `structure.manage`       | Y     | Y                 | N     |
| `users.read`             | Y     | N                 | N     |
| `users.manage`           | Y     | N                 | N     |
| `audit.read`             | Y     | N                 | N     |
| `profile.update`         | Y     | Y                 | Y     |

`units.manage` covers create, update, and archive of unit records. SALES is read-only on `/inventory`. Rate, area, and adjustment on a `SOLD` unit stay locked unless the actor is ADMIN.

Mark as sold is a confirmation panel (not a browser confirm): unit code, current total, required `booking_ref`, optional note. Reverse sale is ADMIN-only and requires a reason of at least 10 characters. Sale freezes `sold_price_pkr` and records `sold_at` / `sold_by`. Reverse clears those three and keeps `booking_ref` in history. Re-import must not overwrite `SOLD` without ADMIN.

Excel-imported sold units (placeholder buyer `Excel Import`) can be corrected by any signed-in role. `sales.correct_imported` returns the unit to Available, marks the imported sale `CORRECTED`, and removes it from Sold. Real bookings and direct sales still require ADMIN buyback.

`structure.manage` covers create, update, and archive of properties, blocks, and floors. Archive is refused when active units remain. SALES is read-only on `/structure`.

`users.manage` is ADMIN-only: create with a temporary password, change role, disable/enable, reset password. An admin cannot demote or disable themselves, and at least one active ADMIN must remain. Disabled accounts cannot sign in; their sessions are revoked. `/settings/users` and `/api/users` enforce the same checks. Every user can update their own name and password on `/settings/profile`.

Matrix source: `src/lib/permissions.ts`.

Unit transfers: `transfers.read` and `transfers.create` for all roles. `transfers.approve` (approve, reject, cancel after print, confirm signed upload, change the fee) is ADMIN only.

`requests.read` is ADMIN only. `/requests` lists pending discount approvals (bookings with a discount above 10%), pending unit merges, and pending transfers. Sales and inventory managers can submit a booking with a discount above 10%; the booking stays `PENDING_DISCOUNT` until an administrator approves or rejects it.
