# Bedrock on Google Play

The Android app carries the whole game inside it (built with Capacitor), so it needs no website.
That lets the free web copy on GitHub Pages be switched off once the Play app is live.

## Test on your phone
Every pull request builds a test APK. Open the pull request > Checks > Android build > Summary,
download **bedrock-test-apk**, unzip it and install `app-debug.apk` on an Android phone
(Android will ask you to allow installs from that app).

## One-time setup: your upload key
Google Play needs every upload signed with the same key. Make it once on your own computer
(keytool comes with Java or Android Studio):

    keytool -genkeypair -v -keystore bedrock-upload.jks -alias bedrock -keyalg RSA -keysize 2048 -validity 10000

Keep `bedrock-upload.jks` and both passwords somewhere safe and backed up. Never commit it.
Then in GitHub: repo Settings > Secrets and variables > Actions > New repository secret, add:

| Secret | Value |
|---|---|
| BEDROCK_KEYSTORE_BASE64 | output of `base64 -w0 bedrock-upload.jks` (macOS: `base64 -i bedrock-upload.jks`) |
| BEDROCK_KEYSTORE_PASSWORD | the keystore password |
| BEDROCK_KEY_ALIAS | `bedrock` |
| BEDROCK_KEY_PASSWORD | the key password |

## Build the Play bundle
Actions tab > Android build > Run workflow. Download **bedrock-play-bundle** and upload
`app-release.aab` in Play Console. Each run gets a higher version number automatically.

## Before the first upload
- Package ID is `io.github.devnumber9coder.bedrock` (capacitor.config.json and android/app/build.gradle).
  It can never change after the first upload, so change it now if you want another.
- Turn on Play App Signing when Play Console offers it (it's the default).

## Switching off the free web copy (after the Play app is live)
1. Move privacy.html to a public page that stays up, and put that address in Play Console.
2. Repo Settings > Pages > turn off GitHub Pages.
3. Repo Settings > General > change visibility to private (free accounts can keep private repos;
   only GitHub Pages from a private repo needs a paid plan).

## Updating the game
Change the web files as usual, merge, then run the workflow again and upload the new bundle.
