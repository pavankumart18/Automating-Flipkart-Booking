// Prereqs: npm init -y
// npm i playwright
// npx playwright install

const { chromium } = require('playwright');
const fs = require('fs');
const path = require('path');

const AUTH_FILE = path.resolve(__dirname, 'playwright_auth.json'); // saved session
const MOBILE = process.env.FLIPKART_MOBILE || '9652156129'; // override via env

function maskMobile(m) {
  return (m || '').replace(/\d(?=\d{2})/g, '*');
}

async function setPincode(page, pincode = '122002') {
  try {
    const inputCandidates = [
      page.getByPlaceholder(/Enter.*Pin.?code/i),
      page.locator('input[name="pincode"]'),
      page.locator('input[type="tel"]').filter({ hasText: '' }),
      page.locator('input[type="text"]').filter({ hasText: '' })
    ];
    let input = null;
    for (const cand of inputCandidates) {
      if (await cand.count() > 0) { input = cand.first(); break; }
    }
    if (input) {
      await input.fill(pincode);
      const checkBtnCandidates = [
        page.getByRole('button', { name: /Check|Apply|Submit|Confirm|VERIFY|Verify|Go|Change/i }),
        page.locator('text=Check'),
        page.locator('text=APPLY'),
        page.locator('text=Apply'),
        page.locator('text=Submit'),
        page.locator('text=Verify'),
        page.locator('text=CHANGE'),
        page.locator('text=Change')
      ];
      for (const btn of checkBtnCandidates) {
        if (await btn.count() > 0) { await btn.first().click({ timeout: 5000 }).catch(()=>{}); break; }
      }
      await page.waitForLoadState('networkidle');
      console.log('Pincode applied:', pincode);
    }
  } catch {}
}

async function productAvailability(page) {
  // Returns { inStock: boolean, reason: string }
  try {
    const notifyMe = await page.locator('text=NOTIFY ME').count();
    const outOfStockText = await page.locator(/Out of stock|Sold Out|Currently unavailable/i).count();
    const addToCart = await page.locator('text=ADD TO CART').count();
    const buyNow = await page.locator('text=BUY NOW').count();
    if (notifyMe > 0 || outOfStockText > 0) return { inStock: false, reason: 'out_of_stock' };
    if (addToCart > 0 || buyNow > 0) return { inStock: true, reason: 'buttons_present' };
    return { inStock: true, reason: 'unknown_layout' };
  } catch {
    return { inStock: true, reason: 'error_checking' };
  }
}

async function waitForOtpFilled(page, timeoutMs = 120000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    const filled = await page.evaluate(() => {
      const inputs = Array.from(document.querySelectorAll('input[type="text"], input[type="tel"], input[autocomplete="one-time-code"]'));
      const otpInputs = inputs.filter(el => {
        const name = (el.getAttribute('name') || '').toLowerCase();
        const aria = (el.getAttribute('aria-label') || '').toLowerCase();
        const cls = (el.className || '').toLowerCase();
        return /otp|one-time/.test(name + ' ' + aria + ' ' + cls);
      });
      const relevant = otpInputs.length ? otpInputs : inputs;
      const values = relevant.map(el => (el.value || '').trim());
      const totalLen = values.join('').length;
      return totalLen >= 6; // typical OTP length
    });
    if (filled) return true;
    await page.waitForTimeout(500);
  }
  return false;
}

(async () => {
  const browser = await chromium.launch({ headless: false }); // visible for OTP/CAPTCHA
  let context;

  // Reuse saved auth state if available
  if (fs.existsSync(AUTH_FILE)) {
    try {
      const storage = JSON.parse(fs.readFileSync(AUTH_FILE, 'utf8'));
      context = await browser.newContext({ storageState: storage });
      console.log('Loaded saved auth state.');
    } catch (e) {
      console.warn('Failed to load saved auth state, starting fresh.', e.message);
      context = await browser.newContext();
    }
  } else {
    context = await browser.newContext();
  }

  const page = await context.newPage();

  // 1) Go to Flipkart home
  await page.goto('https://www.flipkart.com/', { timeout: 60000 });
  await page.waitForLoadState('networkidle');

  // 2) Attempt login if needed - auto-fill mobile, manual OTP in browser
  let loggedIn = false;
  try {
    loggedIn = (await page.locator('text=My Account').count()) > 0 || page.url().includes('/account');
  } catch {}

  if (!loggedIn) {
    console.log('Not logged in. Navigating to login and auto-filling mobile number.');

    // Navigate directly to login page (modal can be inconsistent)
    await page.goto('https://www.flipkart.com/account/login?ret=/', { timeout: 60000 }).catch(() => {});

    // Find mobile/email input field (avoid header search bar)
    let mobileInput = null;
    const inputCandidates = [
      // Exact login input classes provided
      page.locator('input.r4vIwl.BV\\+Dqf'),
      // Named username field
      page.locator('input[name="username"]'),
      // Common placeholders
      page.getByPlaceholder(/Enter Email\/Mobile number/i),
      page.getByPlaceholder(/Enter Email|Enter Mobile|Mobile Number|Phone/i),
      // Fallback: any text input that is not the header search bar
      page.locator('input[type="text"]').filter({ hasNot: page.locator('[name="q"]') })
    ];
    for (const cand of inputCandidates) {
      try {
        if (await cand.count() > 0) { mobileInput = cand.first(); break; }
      } catch {}
    }

    if (mobileInput) {
      await mobileInput.fill(MOBILE);
      console.log('Filled mobile number:', maskMobile(MOBILE));
    } else {
      console.log('Login field not found - please enter your mobile manually.');
    }

    // Click Request OTP / Continue
    const otpBtnCandidates = [
      page.locator('button[type="submit"]'),
      page.getByRole('button', { name: /Request OTP|Get OTP|GET OTP|CONTINUE|Continue|Login/i }),
      page.locator('text=Request OTP'),
      page.locator('text=Get OTP'),
      page.locator('text=GET OTP'),
      page.locator('text=CONTINUE'),
      page.locator('text=Continue'),
      page.locator('text=Login')
    ];
    let clickedOtp = false;
    for (const btn of otpBtnCandidates) {
      try {
        if (await btn.count() > 0) { await btn.first().click({ timeout: 10000 }); clickedOtp = true; break; }
      } catch {}
    }
    if (!clickedOtp) {
      console.log('Could not find Request OTP/Continue button. Please click it manually.');
    }

    // Wait for OTP UI and then auto-click Verify/Login after OTP is entered
    console.log('Please enter the OTP in the browser.');
    await page.locator(/Enter OTP|Verify|Resend OTP|OTP/i).first().waitFor({ state: 'visible', timeout: 45000 }).catch(() => {});

    const otpReady = await waitForOtpFilled(page, 12000);
    if (!otpReady) {
      console.log('OTP not detected as filled within 2 minutes. Proceeding anyway.');
    }

    const verifyBtnCandidates = [
      page.getByRole('button', { name: /Verify|Login|Submit|CONTINUE|Continue|Confirm|Proceed|Request OTP/i }),
      page.locator('text=Verify'),
      page.locator('text=Login'),
      page.locator('text=Submit'),
      page.locator('text=CONTINUE'),
      page.locator('text=Continue'),
      page.locator('text=Confirm'),
      page.locator('text=Proceed'),
      page.locator('text=Request OTP')
    ];
    let clickedVerify = false;
    for (const btn of verifyBtnCandidates) {
      try {
        if (await btn.count() > 0) { await btn.first().click({ timeout: 10000 }); clickedVerify = true; break; }
      } catch {}
    }
    if (!clickedVerify) {
      console.log('Could not locate Verify/Login button — please click it manually.');
    }

    const loginSucceeded = await page.locator('text=My Account').first().waitFor({ state: 'visible', timeout: 12000 }).then(() => true).catch(() => false);
    if (!loginSucceeded) {
      console.log('Login not detected within 2 minutes. If you completed OTP, press ENTER to continue.');
      await new Promise(resolve => { process.stdin.resume(); process.stdin.on('data', () => { process.stdin.pause(); resolve(); }); });
    } else {
      console.log('Login detected.');
    }

    // Save auth state for reuse
    try {
      const storage = await context.storageState();
      fs.writeFileSync(AUTH_FILE, JSON.stringify(storage));
      console.log('Saved auth state to', AUTH_FILE);
    } catch (e) {
      console.warn('Failed to save auth state:', e.message);
    }
  } else {
    console.log('Already logged in.');
  }

  // 3) Navigate to product via search or direct URL
  const searchTerm = process.env.FLIPKART_SEARCH || 'wireless headphones';
  await page.goto('https://www.flipkart.com/', { timeout: 60000 });
  await page.waitForLoadState('domcontentloaded');
  await page.fill('input[name="q"]', searchTerm);
  await page.keyboard.press('Enter');
  await page.waitForLoadState('networkidle');

  // 4) Try products until one is in stock; set pincode if asked
  const results = page.locator('[data-id]');
  const total = await results.count();
  if (total === 0) {
    console.log('No products found for search term.');
    return;
  }
  let targetPage = null;
  for (let i = 0; i < total; i++) {
    const tile = results.nth(i);
    await tile.scrollIntoViewIfNeeded();
    const [maybeNew] = await Promise.all([
      page.context().waitForEvent('page').catch(() => null),
      tile.click()
    ]);
    targetPage = maybeNew || page;
    await targetPage.waitForLoadState('networkidle');

    // Apply pincode if prompted
    await setPincode(targetPage, '122002');

    // Check availability
    const availability = await productAvailability(targetPage);
    if (!availability.inStock) {
      console.log(`Product ${i + 1}/${total} is out of stock. Trying next...`);
      if (maybeNew) { try { await targetPage.close(); } catch {} } else { try { await targetPage.goBack(); } catch {} }
      await page.waitForLoadState('networkidle');
      continue;
    }

    // 5) Add to cart
    const addToCartBtn = targetPage.locator('text=ADD TO CART').first();
    const goToCartBtn = targetPage.locator('text=GO TO CART').first();
    const buyNowBtn = targetPage.locator('text=BUY NOW').first();
    if (await addToCartBtn.count() > 0) {
      await addToCartBtn.click();
      console.log('Clicked Add to Cart.');
      break;
    } else if (await goToCartBtn.count() > 0) {
      await goToCartBtn.click();
      console.log('Clicked Go To Cart.');
      break;
    } else if (await buyNowBtn.count() > 0) {
      await buyNowBtn.click();
      console.log('Clicked Buy Now (cart may be skipped).');
      break;
    } else {
      console.log('Cart/Buy buttons not found. Selecting variant/size may be required. Trying next product...');
      if (maybeNew) { try { await targetPage.close(); } catch {} } else { try { await targetPage.goBack(); } catch {} }
      await page.waitForLoadState('networkidle');
      targetPage = null;
      continue;
    }
  }
  if (!targetPage) {
    console.log('Could not add any product to cart.');
    return;
  }

  // 6) Go to cart
  await targetPage.goto('https://www.flipkart.com/viewcart', { timeout: 60000 });
  await targetPage.waitForLoadState('networkidle');

  // 7) Proceed to checkout (but stop before payment)
  const candidates = [
    'text=Place Order',
    'text=Proceed to Checkout',
    'text=Checkout',
    'text=Continue'
  ];
  let clicked = false;
  for (const sel of candidates) {
    const l = targetPage.locator(sel).first();
    if (await l.count() > 0) {
      await l.click();
      clicked = true;
      break;
    }
  }
  if (!clicked) {
    console.log('Could not find checkout button. UI may differ.');
  }

  console.log('Reached checkout - stopping before payment. Complete payment manually if desired.');

  // Keep browser open so user can finish payment manually.
  // await browser.close();
})();            