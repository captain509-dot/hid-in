// Server-rendered Legal & Account Deletion pages for Apple App Store (5.1.1) & Google Play Data Safety

const BASE_CSS = `
  body { font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; background: #F6F1E6; color: #181614; margin: 0; padding: 24px 16px; line-height: 1.65; }
  main { max-width: 720px; margin: 0 auto; background: #FFFDF8; border: 1px solid #E2D7C3; border-radius: 18px; padding: 28px 24px; box-shadow: 0 4px 18px rgba(27,67,50,0.08); }
  h1 { color: #1B4332; margin-top: 0; font-size: 1.75rem; }
  h2 { color: #245741; font-size: 1.15rem; margin-top: 1.5rem; }
  a { color: #1B4332; font-weight: 600; }
  .badge { display: inline-block; background: #E9F3EE; color: #1B4332; font-size: 0.75rem; font-weight: 700; padding: 3px 10px; border-radius: 999px; margin-bottom: 10px; }
  .box { background: #FBF7EE; border: 1px solid #E2D7C3; border-radius: 12px; padding: 14px 16px; margin: 14px 0; }
  .danger { background: #FEF2F2; border: 1px solid #FECACA; color: #991B1B; }
  label { display: block; font-weight: 700; font-size: 0.85rem; margin: 10px 0 4px; }
  input { width: 100%; box-sizing: border-box; padding: 10px 12px; border: 1.5px solid #D4C7AE; border-radius: 10px; font-size: 0.95rem; background: #fff; color: #181614; }
  button { margin-top: 14px; width: 100%; padding: 12px; border: 0; border-radius: 12px; background: #B91C1C; color: #fff; font-weight: 800; font-size: 0.95rem; cursor: pointer; }
  button:disabled { opacity: 0.55; cursor: not-allowed; }
  #status { margin-top: 12px; font-weight: 700; font-size: 0.9rem; }
  footer { margin-top: 24px; padding-top: 14px; border-top: 1px solid #E2D7C3; font-size: 0.85rem; color: #57534E; display: flex; gap: 16px; flex-wrap: wrap; }
`;

function layout(title, bodyHtml) {
  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>${title} — Hid In (KJV)</title>
  <style>${BASE_CSS}</style>
</head>
<body>
  <main>
    <span class="badge">Hid In — KJV Scripture Memory</span>
    ${bodyHtml}
    <footer>
      <a href="/">Back to Hid In</a>
      <a href="/privacy">Privacy Policy</a>
      <a href="/terms">Terms of Service</a>
      <a href="/delete-account">Delete Account</a>
    </footer>
  </main>
</body>
</html>`;
}

export function renderPrivacyPage() {
  return layout(
    'Privacy Policy',
    `<h1>Privacy Policy</h1>
    <p><strong>Effective Date:</strong> December 28, 2026</p>
    <p>Hid In ("we", "our", or "the App") is a King James Version (KJV) Bible memorization and soul-winning study application. We respect your privacy and collect only the minimum information required to sync your Scripture memory progress across devices.</p>

    <h2>1. Information We Collect</h2>
    <ul>
      <li><strong>Account Information:</strong> Username, email address or phone number (used solely for account recovery), and a salted bcrypt hash of your password.</li>
      <li><strong>Learning Progress:</strong> Completed lessons, verse mastery counts, daily streaks, earned study XP and free in-app Coins, custom KJV courses, friendships, and 1v1 duel scores.</li>
      <li><strong>Community Submissions:</strong> Optional KJV verse recommendations you submit in "What's Your Response?" and any abuse reports or user blocks you create.</li>
    </ul>

    <h2>2. How We Use Information</h2>
    <p>We use your data exclusively to operate app functionality: authenticating your account, syncing study progress across devices, enabling optional friend leaderboards and 1v1 Scripture duels, and moderating community submissions. We do <strong>not</strong> sell your personal data, run third-party ad networks, or track you across other apps or websites.</p>

    <h2>3. Data Security &amp; Retention</h2>
    <p>All network traffic is encrypted in transit using HTTPS/TLS. Passwords are stored exclusively as one-way salted bcrypt hashes. Account data is hosted on managed cloud infrastructure (Render and Neon PostgreSQL) and retained only while your account remains active.</p>

    <h2>4. Account &amp; Data Deletion</h2>
    <p>You may permanently delete your account and all associated data at any time either directly inside the app (<strong>Profile &rarr; Delete Account</strong>) or through our web deletion portal at <a href="/delete-account">/delete-account</a>. Deletion immediately removes your user profile, progress, custom courses, friendships, challenges, and community submissions.</p>

    <h2>5. Age Requirement</h2>
    <p>Hid In is intended for users aged 13 and older. We do not knowingly collect personal information from children under 13.</p>

    <h2>6. Contact</h2>
    <p>For privacy questions or data requests, email <strong>support@hidin.app</strong>.</p>`
  );
}

export function renderTermsPage() {
  return layout(
    'Terms of Service',
    `<h1>Terms of Service</h1>
    <p><strong>Effective Date:</strong> December 28, 2026</p>
    <p>By creating an account or using Hid In, you agree to these Terms of Service.</p>

    <h2>1. Acceptable Use &amp; Community Standards</h2>
    <p>Hid In includes optional community Scripture recommendations and friend duels. You agree not to submit offensive, harassing, spam, or non-Scripture promotional content. We maintain zero tolerance for objectionable content or abusive behavior. Users may report content and block other users at any time, and reported submissions are hidden and reviewed.</p>

    <h2>2. Earned Points &amp; Virtual Coins</h2>
    <p>XP, streaks, and Coins earned in Hid In are 100% free study rewards with no monetary value and cannot be bought, sold, or redeemed for real currency.</p>

    <h2>3. Account Termination</h2>
    <p>You may delete your account at any time in Profile or at <a href="/delete-account">/delete-account</a>. We reserve the right to suspend or remove accounts that violate these community guidelines or attempt to abuse the service.</p>

    <h2>4. Disclaimer</h2>
    <p>Hid In is provided "as is" for personal Bible study and memorization.</p>`
  );
}

export function renderDeleteAccountPage(csrfToken = '') {
  const safeCsrf = String(csrfToken || '').replace(/"/g, '&quot;');
  return layout(
    'Delete Account & Data',
    `<h1>Delete Your Hid In Account</h1>
    <div class="box danger">
      <strong>Permanent Action:</strong> Deleting your account permanently erases your profile, email/phone contact, completed lessons, verse progress, streaks, custom courses, friendships, 1v1 duels, and community submissions. This cannot be undone.
    </div>
    <p>You can delete your account inside the Hid In app (<strong>Profile &rarr; Delete Account</strong>) or submit the verification form below.</p>

    <form id="deleteForm" method="post" action="/delete-account">
      <input type="hidden" name="_csrf" value="${safeCsrf}" />
      <label for="username">Username or Registered Email</label>
      <input id="username" name="username" type="text" required autocomplete="username" placeholder="Your username" />

      <label for="password">Current Password</label>
      <input id="password" name="password" type="password" required autocomplete="current-password" placeholder="Enter your password" />

      <label for="confirmation">Type DELETE to confirm</label>
      <input id="confirmation" name="confirmation" type="text" required pattern="DELETE" placeholder="DELETE" />

      <button type="submit">Permanently Delete My Account &amp; All Data</button>
    </form>
    <p style="font-size:0.85rem;color:#57534E;margin-top:12px;">Need manual assistance? Contact <strong>support@hidin.app</strong> from your registered email address.</p>`
  );
}

export function renderDeleteAccountResultPage({ ok, message }) {
  const safeMsg = String(message || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
  return layout(
    ok ? 'Account Deleted' : 'Deletion Failed',
    `<h1>${ok ? 'Account Permanently Deleted' : 'Could Not Delete Account'}</h1>
    <div class="box ${ok ? '' : 'danger'}">
      <p style="margin:0;font-weight:700;">${safeMsg}</p>
    </div>
    ${ok ? '<p>All associated personal data, progress, and sessions have been erased from our servers.</p>' : '<p><a href="/delete-account">&larr; Try again</a></p>'}`
  );
}
