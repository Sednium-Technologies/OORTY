import assert from "node:assert/strict";
import test from "node:test";
import {
  extractDeepLinkUrlFromArgs,
  extractShareImportCode,
  extractWorkspaceOpenPath,
  isOAuthCallbackUrl,
  isPaymentCallbackUrl,
  isShareImportUrl,
  isWorkspaceOpenUrl,
} from "./desktopDeepLinkUrl.js";

test("desktopDeepLinkUrl accepts both oorty:// and silent legacy zcode:// deep links", () => {
  assert.equal(
    extractDeepLinkUrlFromArgs(["--flag", "oorty://share/import?code=share-1"]),
    "oorty://share/import?code=share-1",
  );
  assert.equal(
    extractDeepLinkUrlFromArgs(["--flag", "zcode://share/import?code=share-2"]),
    "zcode://share/import?code=share-2",
  );
  assert.equal(
    extractDeepLinkUrlFromArgs(["oorty://oauth/callback?state=st1&code=cd1"]),
    "oorty://oauth/callback?state=st1&code=cd1",
  );
  assert.equal(
    extractDeepLinkUrlFromArgs(["zcode://oauth/callback?state=st2&code=cd2"]),
    "zcode://oauth/callback?state=st2&code=cd2",
  );

  assert.equal(isShareImportUrl(new URL("oorty://share/import?code=abc")), true);
  assert.equal(isShareImportUrl(new URL("zcode://share/import?code=abc")), true);
  assert.equal(extractShareImportCode(new URL("oorty://share/import?code=abc")), "abc");
  assert.equal(extractShareImportCode(new URL("zcode://share/import?code=abc")), "abc");

  assert.equal(isOAuthCallbackUrl(new URL("oorty://oauth/callback?state=s")), true);
  assert.equal(isOAuthCallbackUrl(new URL("zcode://oauth/callback?state=s")), true);

  assert.equal(
    isPaymentCallbackUrl(new URL("oorty://payment/callback?provider=p&channel=c&status=ok")),
    true,
  );
  assert.equal(
    isPaymentCallbackUrl(new URL("zcode://payment/callback?provider=p&channel=c&status=ok")),
    true,
  );

  assert.equal(isWorkspaceOpenUrl(new URL("oorty://workspace/open?path=%2Ftmp%2Frepo")), true);
  assert.equal(isWorkspaceOpenUrl(new URL("zcode://workspace/open?path=%2Ftmp%2Frepo")), true);
  assert.equal(
    extractWorkspaceOpenPath(new URL("oorty://workspace/open?path=%2Ftmp%2Frepo")),
    "/tmp/repo",
  );
  assert.equal(
    extractWorkspaceOpenPath(new URL("zcode://workspace/open?path=%2Ftmp%2Frepo")),
    "/tmp/repo",
  );
});
