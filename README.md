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

```javascript
// Initialize with your credentials
CryptoCaller.initialize(
    "https://sandboxportal.tib.finance",
    "your_service_id",
    "your_client_id",
    "your_username",
    "your_password"
);

// Create a session
ServerCaller.createSession("your_client_id", "your_username", "your_password")
  .then(response => {
    if (response.HasError) {
      console.error("Session failed:", response.Messages);
      return;
    }
    console.log("Session created:", response.SessionId);
  })
  .catch(err => console.error("Request failed:", err.message || err));
```

## Two-step sign-in (merchant- or service-level users)

The Quick Start signs in with `ServerCaller.createSession`, which opens a client-level session. A user whose access is limited to a merchant or a service signs in with two calls instead:

1. Call `ServerCaller.getLoginAccessList` with the client ID, username and password. Each entry in `LoginRelations` is one access the user can open: `InternalReferenceType` gives its level (2 client, 4 merchant, 16 service) and `InternalReferenceId` the ID of that client, merchant or service. `Description` is a label for display only.
2. Call `ServerCaller.login` with the same client ID, username and password, and the `LoginsUserRelationsId` of the chosen entry.

A successful `ServerCaller.login()` becomes the session of every later call: the SDK sends it with each request, in place of the `sessionToken` argument. Wait for `login()` to resolve before any other call, and call `CryptoCaller.clearSession()` to sign out. Failed sign-in attempts count toward a temporary lockout, so do not retry in a loop.

```javascript
// No credentials in initialize(): the session comes from login().
CryptoCaller.initialize("https://sandboxportal.tib.finance", "your_service_id");

ServerCaller.getLoginAccessList("your_client_id", "your_username", "your_password")
  .then(accesses => {
    if (accesses.HasError) {
      throw new Error(accesses.Messages);
    }
    // Each entry is one access: pick the one to open
    // (InternalReferenceType: 2 client, 4 merchant, 16 service).
    const access = accesses.LoginRelations[0];
    return ServerCaller.login("your_client_id", "your_username", "your_password", access.LoginsUserRelationsId);
  })
  .then(response => {
    if (response.HasError) {
      throw new Error(response.Messages);
    }
    // From here on, every call uses this session: pass null as its sessionToken.
    return ServerCaller.listServices(null);
  })
  .then(services => console.log(services))
  .catch(err => console.error("Request failed:", err.message || err));
```

## Browser deployment (CORS)

The TIB Finance API does not return cross-origin (CORS) response headers, so a browser page served from a different origin cannot call `https://sandboxportal.tib.finance` directly — the browser blocks the response. Use one of the two supported patterns:

1. **Same-origin reverse proxy** — serve this SDK from your own web server and reverse-proxy the `/Data/*` paths to the TIB Finance API, so the browser only ever calls your own origin.
2. **Server-side SDK** — make the TIB Finance calls from your backend using one of the server-side TIB SDKs (Node.js, Python, Java, PHP, or .NET) and expose only your own endpoints to the browser.

## Security

Credentials placed in browser JavaScript are visible to every visitor. For production, keep credentials on your server and never embed production credentials in publicly served pages.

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
