/**
 * API TIB FINANCE SDK
 *
 * NOTE:
 * You must change the serverURL attribute value to the Production URL
 * if you want to use the SDK in PROD.
 *
 */

class CryptoCaller {
  static serverURL = "";
  static sessionId = "";
  static serviceId;
  static clientId;
  static userName;
  static password;

  // GetLoginAccessList and Login take the user's credentials instead of a session (routes in lower case).
  static SIGN_IN_METHODS = Object.freeze(["/data/getloginaccesslist", "/data/login"]);
  // The SessionId of the last successful Login; used when the sessionId cookie is missing.
  static loginSessionId = "";

  // Size of the RSA key pair made for each call; it protects the server's half of the
  // symmetric key. At 1536 bits the XML text, after the 16-byte client half, fits in one
  // block of the server's RSA-3072 key (343 of 373 bytes); a 2048-bit key would not.
  static CLIENT_RSA_KEY_SIZE = 1536;
  // Without Web Crypto (pages that are not https or localhost), the security library makes
  // the key in JavaScript: about half a second at 1024 bits, several seconds at 1536.
  static FALLBACK_RSA_KEY_SIZE = 1024;

  static initialize(serverURL, serviceId, clientId, userName, password) {
    CryptoCaller.serverURL = serverURL;
    CryptoCaller.serviceId = serviceId;
    CryptoCaller.clientId = clientId;
    CryptoCaller.userName = userName;
    CryptoCaller.password = password;
  }

  static createSession() {
    CryptoCaller.sessionId = CryptoCaller.getCookie("sessionId") || CryptoCaller.loginSessionId;

    if (CryptoCaller.sessionId === null || CryptoCaller.sessionId == "") {
      if (!CryptoCaller.clientId || !CryptoCaller.userName || !CryptoCaller.password) {
        return Promise.reject("No session: call ServerCaller.login() first, or pass the credentials to CryptoCaller.initialize().");
      }
      var methodName = "/data/CreateSession";
      var loginInfo = {
        ClientId: CryptoCaller.clientId,
        Username: CryptoCaller.userName,
        Password: CryptoCaller.password,
      };

      return new Promise(function (resolve, reject) {
        CryptoCaller.performCall(methodName, loginInfo)
          .then(function (data) {
            if (data.HasError) {
              reject(data.Messages);
            } else {
              resolve(data);
              // A Login that succeeded while this call was in flight keeps its session.
              if (!CryptoCaller.loginSessionId) {
                CryptoCaller.setCookie("sessionId", data.SessionId, 1);
                CryptoCaller.sessionId = data.SessionId;
              }
              return CryptoCaller.sessionId;
            }
          })
          .catch(function (error) {
            reject(error.responseText);
          });
      });
    } else {
      return new Promise(function (resolve, reject) {
        resolve(CryptoCaller.sessionId);
      });
    }
  }

  /**
   * Sign out: forget the session of this page.
   * After login(), the session lives in memory until the page reloads, even if
   * the sessionId cookie is deleted; call clearSession() to sign out.
   * The next call then opens a session with the credentials given to
   * initialize(), or is rejected without a request if there are none.
   * The session is not closed on the server; it expires there on its own.
   */
  static clearSession() {
    // A negative number of days gives an expiry in the past, which deletes the cookie.
    CryptoCaller.setCookie("sessionId", "", -1);
    CryptoCaller.sessionId = "";
    CryptoCaller.loginSessionId = "";
  }

  /**
   * Get the TIB FINANCE server public key
   *
   * @returns
   */
  static getPublicKey() {
    return $.ajax({
      url: CryptoCaller.serverURL + "/data/GetPublicKey",
      method: "POST",
    });
  }

  /**
   * Encrypt a key
   * @param {*} getPublicKeyResult
   * @returns
   */
  static cryptKeys(getPublicKeyResult, rsaProvider) {
    var returnData,
      remotePublicRsaProvider,
      localPublicKeyXml,
      mergedPublicKeyAndSymetricKeyArray,
      encryptedLocalPublicKeyAndClientSymetricKeyXml;

    returnData = {
      serverPublicKey: getPublicKeyResult.PublicKeyXmlString, //Public key content
      callNode: getPublicKeyResult.NodeAnswered, //For call affinity
      publicKeyToken: getPublicKeyResult.KeyToken, //Public Key Token ID
      rsaProvider:
        rsaProvider && typeof rsaProvider.Decrypt === "function"
          ? rsaProvider
          : new System.Security.Cryptography.RSACryptoServiceProvider(
              CryptoCaller.FALLBACK_RSA_KEY_SIZE
            ), //A new asymmetric key pair, with which the server encrypts its half of the symmetric key
      symetricKeyClientPart: CryptoCaller.randomArray(16, 255), //Half of the symetric key (CLIENT).
    };

    //Create the rsa provider from the server side received key
    remotePublicRsaProvider =
      new System.Security.Cryptography.RSACryptoServiceProvider();
    remotePublicRsaProvider.FromXmlString(returnData.serverPublicKey);

    //Encrypt both key
    var localPublicKeyUtf8Array = System.Text.Encoding.UTF8.GetBytes(
      returnData.rsaProvider.ToXmlString(false)
    );
    mergedPublicKeyAndSymetricKeyArray =
      returnData.symetricKeyClientPart.concat(localPublicKeyUtf8Array);

    encryptedLocalPublicKeyAndClientSymetricKeyXml =
      remotePublicRsaProvider.Encrypt(
        mergedPublicKeyAndSymetricKeyArray,
        false
      );

    returnData.cryptedPublicKeyAndClientSymetricBase64 =
      System.Convert.ToBase64String(
        encryptedLocalPublicKeyAndClientSymetricKeyXml
      );

    return returnData;
  }

  /**
   * Exchange keys between the application and the TIB FINANCE server
   *
   * @param {*} data
   * @returns
   */
  static performKeyExchange(data) {
    //Prepare the crypted key data to be transmited to the server.
    //Must provide the node received for service affinity and the related key Token to allow the service to use the right private key.
    var keyExchangeData = {
      CallNode: data.callNode,
      KeyToken: data.publicKeyToken,
      AsymetricClientPublicKeyAndClientSymetricXmlBase64:
        data.cryptedPublicKeyAndClientSymetricBase64,
    };

    return new Promise(function (resolve, reject) {
      $.ajax({
        url: CryptoCaller.serverURL + "/data/ExecuteKeyExchange",
        method: "POST",
        data: JSON.stringify({ key: keyExchangeData }),
        contentType: "application/json; charset=utf-8",
        dataType: "json",
        success: function (callResult, status, xhr) {
          resolve({
            callNode: data.callNode,
            keyToken: callResult.FullSymetricKeyToken,
            key: data.symetricKeyClientPart.concat(
              data.rsaProvider.Decrypt(
                System.Convert.FromBase64String(callResult.SymetricHostHalfKey)
              )
            ),
            iv: CryptoCaller.randomArray(16, 255),
          });
        },
        error: reject,
      });
    });
  }

  /**
   * Execute a call to the TIB FINANCE API
   *
   * @param {*} url - The method name to call on TIB FINANCE (e.g., '/Data/ListCustomers')
   * @param {*} cryptedData - The encrypted data to send to TIB FINANCE
   * @returns
   */
  static performTheCall(url, cryptedData) {
    var data = {
      CallNode: cryptedData.callNode,
      KeyToken: cryptedData.keyToken,
      Base64IV: cryptedData.ivBase64,
      Base64CryptedData: cryptedData.data,
    };

    return new Promise(function (resolve, reject) {
      $.ajax({
        url: CryptoCaller.serverURL + url,
        type: "POST",
        data: JSON.stringify({ data: data }),
        contentType: "application/json; charset=utf-8",
        dataType: "json",
        success: function (data, textStatus, jqXHR) {
          resolve({
            cryptedData: data.CryptedBase64Data,
            iv: data.IV,
          });
        },
        error: reject,
      });
    });
  }

  //Tools
  static randomArray(length, max) {
    return Array.from(crypto.getRandomValues(new Uint8Array(length)));
  }

  /**
   * Create the client RSA key pair. Web Crypto makes it where the page has it (https pages
   * and localhost); the security library then decrypts with it, as Web Crypto has no
   * PKCS#1 v1.5 decryption. Elsewhere the security library makes a smaller key itself.
   *
   * @returns A promise of an RSACryptoServiceProvider holding the new key pair
   */
  static createClientRsaProvider() {
    var fallback = function () {
      return new System.Security.Cryptography.RSACryptoServiceProvider(
        CryptoCaller.FALLBACK_RSA_KEY_SIZE
      );
    };
    var subtle = typeof crypto !== "undefined" ? crypto.subtle : undefined;
    if (!subtle) {
      return Promise.resolve(fallback());
    }
    // Inside then(), so that a generateKey that throws instead of rejecting also falls back.
    return Promise.resolve()
      .then(function () {
        return subtle.generateKey(
          {
            name: "RSA-OAEP",
            modulusLength: CryptoCaller.CLIENT_RSA_KEY_SIZE,
            publicExponent: new Uint8Array([1, 0, 1]),
            hash: "SHA-256",
          },
          true,
          ["encrypt", "decrypt"]
        );
      })
      .then(function (keyPair) {
        return subtle.exportKey("jwk", keyPair.privateKey);
      })
      .then(CryptoCaller.rsaProviderFromJwk)
      .catch(fallback);
  }

  /**
   * Load a JWK RSA private key into the security library.
   */
  static rsaProviderFromJwk(jwk) {
    var toBase64 = function (base64url) {
      var base64 = base64url.replace(/-/g, "+").replace(/_/g, "/");
      return base64 + "===".slice((base64.length + 3) % 4);
    };
    var toBigInt = function (base64url) {
      var hex = Array.from(atob(toBase64(base64url)), function (c) {
        return ("0" + c.charCodeAt(0).toString(16)).slice(-2);
      }).join("");
      return BigInt("0x" + hex);
    };
    if (atob(toBase64(jwk.n)).length !== CryptoCaller.CLIENT_RSA_KEY_SIZE / 8) {
      // A modulus of another length (a leading zero byte, say) would break the decryption.
      throw new Error("Unexpected RSA key size");
    }
    var p = jwk.p, q = jwk.q, dp = jwk.dp, dq = jwk.dq;
    var inverseQ = toBase64(jwk.qi);
    if (toBigInt(p) < toBigInt(q)) {
      // The library's CRT decryption needs p > q: swap the primes and recompute q^-1 mod p.
      [p, q, dp, dq] = [q, p, dq, dp];
      var hex = CryptoCaller.modInverse(toBigInt(q), toBigInt(p)).toString(16);
      if (hex.length % 2) {
        hex = "0" + hex;
      }
      inverseQ = btoa(
        hex.match(/../g).map(function (h) {
          return String.fromCharCode(parseInt(h, 16));
        }).join("")
      );
    }
    var provider = new System.Security.Cryptography.RSACryptoServiceProvider();
    provider.FromXmlString(
      "<RSAKeyValue><Modulus>" + toBase64(jwk.n) + "</Modulus><Exponent>" + toBase64(jwk.e) +
        "</Exponent><P>" + toBase64(p) + "</P><Q>" + toBase64(q) + "</Q><DP>" + toBase64(dp) +
        "</DP><DQ>" + toBase64(dq) + "</DQ><InverseQ>" + inverseQ + "</InverseQ><D>" +
        toBase64(jwk.d) + "</D></RSAKeyValue>"
    );
    return provider;
  }

  /**
   * The inverse of a modulo m (BigInt values), by the extended Euclidean algorithm.
   */
  static modInverse(a, m) {
    var r0 = m, r1 = a % m, t0 = BigInt(0), t1 = BigInt(1), quotient, next;
    while (r1 !== BigInt(0)) {
      quotient = r0 / r1;
      next = r0 - quotient * r1;
      r0 = r1;
      r1 = next;
      next = t0 - quotient * t1;
      t0 = t1;
      t1 = next;
    }
    return ((t0 % m) + m) % m;
  }

  /**
   * Encrypts data and executes a call to the TIB FINANCE API
   *
   * @param {*} url - The method name to call on TIB FINANCE (e.g., '/Data/ListCustomers')
   * @param {*} data - The plaintext data to encrypt and send to TIB FINANCE
   * @returns
   */
  static performCall(url, data) {
    return new Promise(function (resolve, reject) {
      let encryptionKey;
      CryptoCaller.getCryptedCallKeyData()
        .then(function (callEncryptionKey) {
          encryptionKey = callEncryptionKey.key;
          return CryptoCaller.cryptData(data, callEncryptionKey);
        })
        .then(function (cryptedData) {
          return CryptoCaller.performTheCall(url, cryptedData);
        })
        .then(function (cryptedCallResult) {
          return CryptoCaller.decryptCallData(cryptedCallResult, encryptionKey);
        })
        .then(function (decryptedData) {
          resolve(decryptedData);
        })
        .catch(function (error) {
          reject(error);
        });
    });
  }

  /**
   * Prepare the data by adding the sessionId and service Id
   * This method should be used after the session has been created
   *
   * @param {*} data
   * @param {*} serviceId
   * @param {*} session
   * @returns
   */
  static prepareData(data, serviceId, sessionId) {
    data.SessionToken = sessionId;
    data.ServiceId = serviceId;

    return data;
  }

  /**
   * Call the TIB FINANCE API
   * This method is the entry point to the SDK. It should be used by the project integrating the SDK
   * GetLoginAccessList and Login are sent without a session; a successful Login
   * becomes the session of every later call.
   *
   * @param {*} methodName
   * @param {*} data
   * @returns
   */
  static callTibFinance(methodName, data) {
    var route = String(methodName).toLowerCase();
    if (CryptoCaller.SIGN_IN_METHODS.includes(route)) {
      return CryptoCaller.performCall(methodName, data).then(function (result) {
        if (route === "/data/login" && result && !result.HasError) {
          CryptoCaller.sessionId = result.SessionId;
          CryptoCaller.loginSessionId = result.SessionId;
          CryptoCaller.setCookie("sessionId", result.SessionId, 1);
        }
        return result;
      });
    }

    return new Promise(function (resolve, reject) {
      CryptoCaller.createSession(
        CryptoCaller.clientId,
        CryptoCaller.userName,
        CryptoCaller.password
      )
        .then(function (sessionId) {
          return CryptoCaller.prepareData(
            data,
            CryptoCaller.serviceId,
            CryptoCaller.sessionId
          );
        })
        .then(function (data) {
          return CryptoCaller.performCall(methodName, data);
        })
        .then(resolve)
        .catch(reject);
    });
  }

  /**
   * Encrypt the symmetric key and perform key exchange
   *
   * @returns
   */
  static getCryptedCallKeyData() {
    return new Promise(function (resolve, reject) {
      Promise.all([CryptoCaller.getPublicKey(), CryptoCaller.createClientRsaProvider()])
        .then(function (results) {
          return CryptoCaller.cryptKeys(results[0], results[1]);
        }) //Crypt the symetric key and the local PublicKey(that the server will use the crypt the return) using the server provided public key.
        .then(function (data) {
          return CryptoCaller.performKeyExchange(data);
        })
        .then(resolve)
        .catch(reject);
    });
  }

  /**
   * Encrypt the data
   *
   * @param {*} data
   * @param {*} callEncryptionKey
   * @returns
   */
  static cryptData(data, callEncryptionKey) {
    var stringToCrypt, byteArrayToCrypt;

    stringToCrypt = JSON.stringify(data);
    byteArrayToCrypt = System.Text.Encoding.UTF8.GetBytes(stringToCrypt);

    return {
      callNode: callEncryptionKey.callNode,
      keyToken: callEncryptionKey.keyToken,
      ivBase64: System.Convert.ToBase64String(callEncryptionKey.iv),
      data: CryptoCaller.encryptRijdnael(
        callEncryptionKey.key,
        callEncryptionKey.iv,
        byteArrayToCrypt
      ),
    };
  }

  /**
   * Encryption method used to encrypt the data
   *
   * @param {*} key
   * @param {*} iv
   * @param {*} input
   * @returns
   */
  static encryptRijdnael(key, iv, input) {
    // Create an instance of the Rijndael class.
    var cipher = new System.Security.Cryptography.RijndaelManaged();
    // Get cryptor as System.Security.Cryptography.ICryptoTransform class.
    var cryptor = cipher.CreateEncryptor(key, iv);
    // Create new Input.
    return CryptoCaller.CipherStreamWriteToB64(cryptor, input);
  }

  static CipherStreamWriteToB64(cryptor, input) {
    var outputBuffer = CryptoCaller.CipherStreamWrite(cryptor, input);
    return System.Convert.ToBase64String(outputBuffer);
  }

  static CipherStreamWrite(cryptor, input) {
    var bufferLength = 0;

    if (input.length) {
      bufferLength = input.length;
    } else if (input.byteLength) {
      bufferLength = input.byteLength;
    }
    var inputBuffer = new System.Byte(bufferLength);
    // Copy data bytes to input buffer.
    System.Buffer.BlockCopy(input, 0, inputBuffer, 0, inputBuffer.length);
    // Create a MemoryStream to hold the output bytes.
    var stream = new System.IO.MemoryStream();
    // Create a CryptoStream through which we are going to be processing our data.
    var mode = System.Security.Cryptography.CryptoStreamMode.Write;
    var cryptoStream = new System.Security.Cryptography.CryptoStream(
      stream,
      cryptor,
      mode
    );
    // Start the crypting process.
    cryptoStream.Write(inputBuffer, 0, inputBuffer.length);
    // Finish crypting.
    cryptoStream.FlushFinalBlock();
    // Convert data from a memoryStream into a byte array.
    var outputBuffer = stream.ToArray();
    // Close both streams.
    stream.Close();
    cryptoStream.Close();
    return outputBuffer;
  }

  /**
   * Decrypt the data
   *
   * @param {*} cryptedCallResult
   * @param {*} encryptionKey
   * @returns
   */
  static decryptCallData(cryptedCallResult, encryptionKey) {
    var decryptedResponse;

    decryptedResponse = CryptoCaller.decryptRijdnael(
      encryptionKey,
      cryptedCallResult.iv,
      System.Convert.FromBase64String(cryptedCallResult.cryptedData)
    );

    return JSON.parse(decryptedResponse);
  }

  /**
   * Decryption method used to decrypt the data
   *
   * @param {*} key
   * @param {*} iv
   * @param {*} input
   * @returns
   */
  static decryptRijdnael(key, iv, input) {
    // Create an instance of the Rijndael class.
    var cipher = new System.Security.Cryptography.RijndaelManaged();
    // Get cryptor as System.Security.Cryptography.ICryptoTransform class.
    var cryptor = cipher.CreateDecryptor(key, iv);
    // Create new Input.
    return CryptoCaller.CipherStreamRead(cryptor, input);
  }

  static CipherStreamRead(cryptor, input) {
    var outputBuffer = CryptoCaller.CipherStreamReadBytes(cryptor, input);
    return System.Text.Encoding.UTF8.GetString(outputBuffer);
  }

  static CipherStreamReadBytes(cryptor, input) {
    var bufferLength = 0;

    if (input.length) {
      bufferLength = input.length;
    } else if (input.byteLength) {
      bufferLength = input.byteLength;
    }
    var inputBuffer = new System.Byte(bufferLength);
    // Copy data bytes to input buffer.
    System.Buffer.BlockCopy(input, 0, inputBuffer, 0, bufferLength);
    // Create a MemoryStream to hold the output bytes.
    var stream = new System.IO.MemoryStream();

    // Create a CryptoStream through which we are going to be processing our data.
    var mode = System.Security.Cryptography.CryptoStreamMode.Write;
    var cryptoStream = new System.Security.Cryptography.CryptoStream(
      stream,
      cryptor,
      mode
    );
    // Start the crypting process.
    cryptoStream.Write(inputBuffer, 0, bufferLength);
    // Finish crypting.
    cryptoStream.FlushFinalBlock();
    // Convert data from a memoryStream into a byte array.
    var outputBuffer = stream.ToArray();
    // Close both streams.
    stream.Close();
    cryptoStream.Close();

    return outputBuffer;
  }

  static getCookie(name) {
    var nameEQ = name + "=";
    var ca = document.cookie.split(";");
    for (var i = 0; i < ca.length; i++) {
      var c = ca[i];
      while (c.charAt(0) === " ") c = c.substring(1, c.length);
      if (c.indexOf(nameEQ) === 0) return c.substring(nameEQ.length, c.length);
    }
    return null;
  }

  static setCookie(name, value, days) {
    var expires = "";
    if (days) {
      var date = new Date();
      // Capped at 8 hours, the platform's default maximum session lifetime.
      var time = Math.min(days * 24, 8) * 60 * 60 * 1000;
      date.setTime(date.getTime() + time);
      expires = "; expires=" + date.toUTCString();
    }
    var secure = typeof location !== "undefined" && location.protocol === "https:" ? "; Secure" : "";
    document.cookie = name + "=" + (value || "") + expires + "; path=/; SameSite=Strict" + secure;
  }
}
