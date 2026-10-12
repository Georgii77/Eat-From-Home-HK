# Member 6 - Dashboard, Integration & Testing

## Role

Member 6 is responsible for connecting the REG and ORD modules through the dashboard, supporting the required Phase II demo flow, adding command/error logging, and helping test the integrated system.

## Current Integration

The dashboard currently integrates with the REG module completed by Member 2.

The following REG features are connected:

- Login
- Registration
- Profile editing
- Logout
- Authenticated requests
- Role information
- Command and error logging

## Dashboard Flow

The current dashboard supports:

1. Login
2. Open dashboard
3. View profile
4. Edit profile name
5. Browse menu
6. View command/error console
7. Logout

## ORD Integration

The dashboard also includes integration points for the ORD module.

Expected ORD endpoints:

```text
GET /api/menu
GET /api/orders
POST /api/orders
PUT /api/orders/:id/status
