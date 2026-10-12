# Member 6 - Integration Test Checklist

## REG Integration

- [ ] User can register a new customer account
- [ ] User can log in with a valid account
- [ ] Invalid login displays an error
- [ ] Logged-in user can view profile information
- [ ] User can edit profile name
- [ ] User can log out
- [ ] Protected API requests require authentication

## Dashboard

- [ ] Dashboard opens after successful login
- [ ] User role is displayed correctly
- [ ] Profile information is displayed correctly
- [ ] Menu can be loaded from the backend
- [ ] Command/error console displays API activity
- [ ] Console can be cleared

## ORD Integration

These tests will be completed once the final ORD modules are merged.

- [ ] Customer can browse restaurant menu
- [ ] Customer can place an order
- [ ] Restaurant can view incoming orders
- [ ] Restaurant can accept an order
- [ ] Restaurant can reject an order
- [ ] Accepted order can move to Preparing
- [ ] Preparing order can move to Ready
- [ ] Invalid order state transitions are prevented
- [ ] Role permissions are enforced

## Required Phase II Demo Flow

The final integrated system must support:

```text
LOGIN
-> BROWSE MENU
-> PLACE ORDER
-> ACCEPT / REJECT
-> PREPARING
-> READY
