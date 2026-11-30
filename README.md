# TIB Finance JavaScript (Browser) SDK

![JavaScript](https://img.shields.io/badge/javascript-ES6%2B-yellow)

Browser JavaScript SDK for the TIB Finance payment processing API.

## Installation

```bash
git clone https://github.com/TibFinance/TibJavascriptSdk.git
```

You can also download the packaged browser SDK (zip) from the latest [GitHub release](https://github.com/TibFinance/TibJavascriptSdk/releases).

Include in your HTML (all four scripts are required):

```html
<!-- jQuery 3.x is required for HTTP transport -->
<script src="https://code.jquery.com/jquery-3.7.1.min.js"></script>

<script src="tib-finance/security.min.js"></script>
<script src="tib-finance/CryptoCaller.js"></script>
<script src="tib-finance/ServerCaller.js"></script>
```

## Quick Start

This SDK is for pages your own staff use, where the person signs in at run time. Never write a username or password into page source. For pages that payers or the public open, see [Security](#security).

```html
<form id="tib-sign-in">
  <input name="clientId" placeholder="Client ID" required>
  <input name="username" placeholder="Username" autocomplete="username" required>
  <input name="password" type="password" placeholder="Password" autocomplete="current-password" required>
  <select name="access" hidden></select>
  <button>Sign in</button>
</form>

<script>
  // Your own site's address: it forwards the TIB Finance API paths (see Browser deployment).
  // Your service ID: it replaces every serviceId argument (see Signing in).
  CryptoCaller.initialize(window.location.origin, "your_service_id");
  CryptoCaller.clearSession(); // each visit signs in again

  const form = document.getElementById("tib-sign-in");
  form.addEventListener("submit", async event => {
    event.preventDefault();
    const { clientId, username, password, access } = form.elements;
    try {
      if (access.hidden) {
        const list = await ServerCaller.getLoginAccessList(clientId.value, username.value, password.value);
        if (list.HasError) {
          throw new Error(list.Messages);
        }
        access.replaceChildren(...list.LoginRelations.map(entry =>
          new Option(entry.Description + (entry.IsReadOnly ? " (read-only)" : ""), entry.LoginsUserRelationsId)));
        if (list.LoginRelations.length > 1) {
          access.hidden = false; // several: the person chooses, then submits again
          return;
        }
      }
      const signIn = await ServerCaller.login(clientId.value, username.value, password.value, access.value);
      if (signIn.HasError) {
        throw new Error(signIn.Messages);
      }
      password.value = "";
      access.hidden = true;
      form.hidden = true;
      // Every later call uses this session: pass null as its sessionToken.
      const services = await ServerCaller.listServices(null);
      if (services.HasError) {
        throw new Error(services.Messages);
      }
      console.log(services.Services);
    } catch (err) {
      console.error("Request failed:", err.message || err);
    }
  });
</script>
```

## Signing in

The Quick Start signs in with two calls:

1. `ServerCaller.getLoginAccessList` with the client ID, username and password. Each entry in `LoginRelations` is one access the user can open: `InternalReferenceType` gives its level (usually 2 client, 4 merchant, 16 service), `InternalReferenceId` the ID of that client, merchant or service, and `Description` a label for display only. The list has no fixed order: let the person choose. On an access with `IsReadOnly`, calls that change data are refused.
2. `ServerCaller.login` with the same client ID, username and password, and the `LoginsUserRelationsId` of the chosen entry. See [Login](https://doc.tib.finance/eng/Session/Login) for merchant-level sessions.

A successful `login()` becomes the session of every later call made by this SDK on your site, in every tab: the SDK sends it in place of the `sessionToken` argument, and does not keep the password. A later sign-in in another tab replaces it for all tabs. Wait for `login()` to resolve before any other call.

**The service ID.** Every call also sends the service ID given to `CryptoCaller.initialize()`. It replaces the `serviceId` argument of the 16 methods that take one, and on a client-level session `getPayment` and `revertTransfer` find only payments of that service. Pass your real service ID: with the placeholder, these calls fail with "The request could not be read: the value of 'ServiceId' is not valid."

**When the session ends.** The session can end long before the SDK's cookie expires. A call on an ended session answers `HasError` with "Need an authenticated user to perform this action" or "Your session is expired. Please you must log again.": call `CryptoCaller.clearSession()` and show the sign-in form again. Check every response:

```javascript
function checkResponse(response) {
  if (/Need an authenticated user|Your session is expired/.test(response.Messages)) {
    CryptoCaller.clearSession();
    form.hidden = false; // the Quick Start's sign-in form
  }
  if (response.HasError) {
    throw new Error(response.Messages);
  }
  return response;
}

ServerCaller.listServices(null)
  .then(checkResponse)
  .then(services => console.log(services.Services))
  .catch(err => console.error("Request failed:", err.message || err));
```

**Lockout.** Failed sign-ins count toward a temporary lockout of the address the API sees ("Too many login attempts from this address. ..."), and each attempt during the lockout can extend it. Behind your proxy, all your staff share its address: anyone's failures lock sign-in for everyone. Do not retry in a loop, and let only your own staff reach the proxy.

Do not use `ServerCaller.createSession` in this SDK. Later calls never use the session it returns, and it runs only when a session is already open or `CryptoCaller.initialize()` holds a username and password, which then stay in the page while it is open.

## Browser deployment (CORS)

The TIB Finance API does not accept cross-origin calls from your site's pages: the browser blocks the response. Use one of the two supported patterns:

1. **Same-origin reverse proxy** — serve this SDK from your own web server and reverse-proxy every path under `/data/` to the TIB Finance API (`https://sandboxportal.tib.finance` while you test), so the browser only ever calls your own origin. The SDK writes this path both as `/data/` and as `/Data/`: match it without regard to case. Forward only the request body and its `Content-Type`, and return the response with its `Content-Type`; do not forward your site's cookies or authorization headers. Let only your own staff reach the proxy (see Lockout, above).
2. **Server-side SDK** — make the TIB Finance calls from your backend using one of the server-side TIB SDKs (Node.js, Python, Java, PHP, or .NET) and expose only your own endpoints to the browser.

## Security

- **No credentials in page source.** Anyone who opens the page can read a username or password written into it, its scripts or its build, and use that user's access to the API.
- **Pages for your own staff only.** Use this SDK only on pages that only your own staff use, where each staff member signs in with their own TIB Finance user.
- **Payer and public pages.** Do not use this SDK there: call the TIB Finance API from your backend with a server-side SDK.
- **The session is a credential too.** Until it ends, whoever holds the session can call the API as the user who opened it. `CryptoCaller.clearSession()` signs the page out but does not end the session. Serve the page over HTTPS only, and load only scripts you trust on it: any script on the page can read the session.
- **One session per site.** The SDK keeps the session in a cookie named `sessionId` (path `/`), shared by every tab of your site and sent to your server with each request. It survives reloads and browser restarts for 8 hours after sign-in; `clearSession()` in one tab leaves the other tabs signed in. On a shared computer, sign out with `clearSession()` and close every tab of the site. Do not use the cookie name `sessionId` for anything else on the same host or a parent domain.

## Documentation

For the complete API reference and guides, visit [doc.tib.finance](https://doc.tib.finance).

This SDK provides access to **71 API methods** for payment processing, merchant management, and financial operations.

## Other TIB Finance SDKs

| SDK | Repository |
|-----|------------|
| Python | [TibPythonSdk](https://github.com/TibFinance/TibPythonSdk) |
| Java | [TibJavaSdk](https://github.com/TibFinance/TibJavaSdk) |
| .NET Core | [TibDotNetCoreSdk](https://github.com/TibFinance/TibDotNetCoreSdk) |
| .NET Framework | [TibDotNetSdk](https://github.com/TibFinance/TibDotNetSdk) |
| PHP | [TibPhpSdk](https://github.com/TibFinance/TibPhpSdk) |
| Node.js | [TibNodeJsSdk](https://github.com/TibFinance/TibNodeJsSdk) |

## License

This project is licensed under the MIT License - see the [LICENSE](LICENSE) file for details.

`tib-finance/security.min.js` is not covered by the MIT License above. It is a modified copy of the Jocys.com JavaScript.NET Classes (Copyright (c) 2007 Evaldas Jocys), licensed under the Code Project Open License (CPOL) 1.02 (https://spdx.org/licenses/CPOL-1.02.html). It also contains code under other licenses: AES, Copyright 2005 Herbert Hanewinkel, www.haneWIN.de (its own permissive license); SHA-1, Copyright Paul Johnston 2000-2002, and Base64, Copyright (c) 2004 Mikael Grev, MiG InfoCom AB (BSD License); parts from Mono, (C) 2002, 2003 Motus Technologies Inc. and Copyright (C) 2004-2005 Novell, Inc., and from the Microsoft .NET Framework, Copyright (c) Microsoft Corporation (MIT License); and Leemon Baird's Big Integer Library (public domain). The full notices and license texts are in the comment at the top of that file.

The CPOL has conditions that the MIT License does not have. Among them: the file may not be sold on its own or sublicensed, its warranty disclaimer must be passed on with every copy, it may not be used for illegal, immoral or improper purposes, and it has an indemnity clause. Read the license before you redistribute the file. If you redistribute it, for example from a web site or inside an application bundle, keep the comment at the top of the file (it starts with `/*!`, which most minifiers keep) and copy its notices into your application's documentation.

## Support

- Documentation: [doc.tib.finance](https://doc.tib.finance)
- Email: support@tib.finance
