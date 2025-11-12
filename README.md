# Auto Flipkart Fast Automation

Automates Flipkart login (you only enter OTP), product search, add to cart, and proceeding to checkout using Playwright. Fast mode is enabled by default: lighter waits, parallel checks, and blocked heavy resources so flows feel snappy.

## Prerequisites
- Node.js 16+ installed
- One-time Playwright browser install: `npx playwright install`

## Install
```
npm install
```

## Run
```
npm start
```
This launches a browser. Enter the OTP when prompted. The script detects login automatically, searches, adds product to cart, and proceeds to checkout (stops before payment).

## Configuration (optional)
- `FLIPKART_MOBILE`: mobile number to prefill (default set in script)
- `FLIPKART_SEARCH`: search term (default: `wireless headphones`)
- `FLIPKART_PINCODE`: delivery pincode (default: `122002`)
- `FLIPKART_FAST`: fast mode toggle (default: on). Set to `0` to disable.
- `FLIPKART_HEADLESS`: set to `1` to force headless (only recommended when login is already saved).

Examples (PowerShell):
```
$env:FLIPKART_MOBILE='9xxxxxxxxx'
$env:FLIPKART_SEARCH='iphone 15'
$env:FLIPKART_PINCODE='560001'
npm start
```

## Features
- Fast mode default: minimal waiting, parallel locator checks, resource blocking
- Robust login detection post-OTP (supports redirect and SPA state)
- Saves auth state to `playwright_auth.json` for reuse
- Pincode applied automatically when prompted
- Adds to cart and proceeds to checkout page

## Notes
- Keep the browser visible for OTP entry. Headless can be enabled later after auth is saved.
- Fast mode may skip some heavy page assets; if a button is missing due to slow UI, set `FLIPKART_FAST=0` temporarily.
- Payment is not automated; complete manually if desired.

## Troubleshooting
- If login isn’t detected immediately after OTP, the script auto-retries by navigating to the homepage. If issues persist, run with `FLIPKART_FAST=0` and try again.
- Clear saved auth by deleting `playwright_auth.json` if you need a fresh login.

