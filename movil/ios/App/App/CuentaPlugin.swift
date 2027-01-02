// Entrar con Apple o con Google. Aquí solo se consigue el permiso firmado por
// ellos; la sesión la abre Supabase desde la web (signInWithIdToken).
import AuthenticationServices
import Capacitor
import CryptoKit
import UIKit

@objc(CuentaPlugin)
class CuentaPlugin: CAPPlugin, CAPBridgedPlugin {
    let identifier = "CuentaPlugin"
    let jsName = "Cuenta"
    let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "apple", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "google", returnType: CAPPluginReturnPromise),
    ]
    // Solo desde el hilo principal. Uno cada vez: una segunda petición se rechaza.
    private var llamada: CAPPluginCall?
    private var nonce = ""
    private var web: ASWebAuthenticationSession?

    private static func azar() -> String {
        Self.base64url(Data((0..<32).map { _ in UInt8.random(in: .min ... .max) })) // generador seguro del sistema
    }
    private static func base64url(_ d: Data) -> String {
        d.base64EncodedString().replacingOccurrences(of: "+", with: "-")
            .replacingOccurrences(of: "/", with: "_").replacingOccurrences(of: "=", with: "")
    }
    private static func sha(_ s: String) -> Data { Data(SHA256.hash(data: Data(s.utf8))) }
    /// A ellos les llega la huella del nonce; a Supabase, el original
    private static func huella(_ s: String) -> String { sha(s).map { String(format: "%02x", $0) }.joined() }

    private func acabar(_ datos: [String: Any]?, _ error: String = "", _ codigo: String = "fallo") {
        let c = llamada
        llamada = nil
        web = nil
        if let datos { c?.resolve(datos) } else { c?.reject(error, codigo) }
    }

    @objc func apple(_ call: CAPPluginCall) {
        DispatchQueue.main.async {
            guard self.llamada == nil else { return call.reject("Ya hay uno abierto", "ocupado") }
            self.llamada = call
            self.nonce = Self.azar()
            let p = ASAuthorizationAppleIDProvider().createRequest()
            p.requestedScopes = [.fullName, .email]
            p.nonce = Self.huella(self.nonce)
            let c = ASAuthorizationController(authorizationRequests: [p])
            c.delegate = self
            c.presentationContextProvider = self
            c.performRequests()
        }
    }

    /// `cliente`: el identificador de iOS de Google Cloud (es público, no es una clave)
    @objc func google(_ call: CAPPluginCall) {
        let cola = ".apps.googleusercontent.com"
        guard let cliente = call.getString("cliente"), cliente.hasSuffix(cola) else { return call.reject("Falta el cliente") }
        DispatchQueue.main.async {
            guard self.llamada == nil else { return call.reject("Ya hay uno abierto", "ocupado") }
            self.llamada = call
            self.nonce = Self.azar()
            let estado = Self.azar(), verificador = Self.azar()
            let esquema = "com.googleusercontent.apps." + cliente.dropLast(cola.count)
            let vuelta = esquema + ":/oauth2redirect"
            var u = URLComponents(string: "https://accounts.google.com/o/oauth2/v2/auth")!
            u.queryItems = [
                "client_id": cliente, "redirect_uri": vuelta, "response_type": "code", "scope": "openid email profile",
                "state": estado, "nonce": Self.huella(self.nonce), "prompt": "select_account",
                "code_challenge": Self.base64url(Self.sha(verificador)), "code_challenge_method": "S256",
            ].map { URLQueryItem(name: $0.key, value: $0.value) }
            let s = ASWebAuthenticationSession(url: u.url!, callbackURLScheme: esquema) { url, error in
                DispatchQueue.main.async {
                    guard let url else {
                        let fuera = (error as? ASWebAuthenticationSessionError)?.code == .canceledLogin
                        return self.acabar(nil, error?.localizedDescription ?? "Google no ha contestado", fuera ? "cancelado" : "fallo")
                    }
                    let q = URLComponents(url: url, resolvingAgainstBaseURL: false)?.queryItems ?? []
                    let valor = { (n: String) in q.first { $0.name == n }?.value }
                    guard valor("state") == estado, let codigo = valor("code") else {
                        return self.acabar(nil, "Google: \(valor("error") ?? "respuesta no válida")", valor("error") == "access_denied" ? "cancelado" : "fallo")
                    }
                    self.canjear(["client_id": cliente, "redirect_uri": vuelta, "grant_type": "authorization_code",
                                  "code": codigo, "code_verifier": verificador])
                }
            }
            s.presentationContextProvider = self
            self.web = s
            if !s.start() { self.acabar(nil, "No se ha podido abrir Google") }
        }
    }

    private func canjear(_ campos: [String: String]) {
        var r = URLRequest(url: URL(string: "https://oauth2.googleapis.com/token")!)
        r.httpMethod = "POST"
        r.setValue("application/x-www-form-urlencoded", forHTTPHeaderField: "Content-Type")
        let libres = CharacterSet(charactersIn: "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789-._~")
        r.httpBody = Data(campos.map { "\($0.key)=\($0.value.addingPercentEncoding(withAllowedCharacters: libres) ?? "")" }
            .joined(separator: "&").utf8)
        URLSession.shared.dataTask(with: r) { datos, _, error in
            let j = datos.flatMap { try? JSONSerialization.jsonObject(with: $0) } as? [String: Any]
            let id = j?["id_token"] as? String, acceso = j?["access_token"] as? String
            let fallo = error?.localizedDescription ?? (j?["error"] as? String) ?? "sin respuesta"
            DispatchQueue.main.async {
                guard let id else { return self.acabar(nil, "Google: \(fallo)") }
                self.acabar(["token": id, "acceso": acceso ?? "", "nonce": self.nonce])
            }
        }.resume()
    }
}

extension CuentaPlugin: ASAuthorizationControllerDelegate, ASAuthorizationControllerPresentationContextProviding,
                        ASWebAuthenticationPresentationContextProviding {
    private var ventana: ASPresentationAnchor { bridge?.viewController?.view.window ?? ASPresentationAnchor() }
    func presentationAnchor(for controller: ASAuthorizationController) -> ASPresentationAnchor { ventana }
    func presentationAnchor(for session: ASWebAuthenticationSession) -> ASPresentationAnchor { ventana }

    func authorizationController(controller: ASAuthorizationController, didCompleteWithAuthorization a: ASAuthorization) {
        guard let c = a.credential as? ASAuthorizationAppleIDCredential,
              let t = c.identityToken, let token = String(data: t, encoding: .utf8) else { return acabar(nil, "Apple no ha dado la credencial") }
        acabar([
            "token": token, "nonce": nonce,
            // Solo lo manda la primera vez que se entra
            "nombre": c.fullName?.givenName ?? "",
            // Vale cinco minutos: sirve para retirar el permiso al borrar la cuenta
            "codigo": c.authorizationCode.flatMap { String(data: $0, encoding: .utf8) } ?? "",
        ])
    }
    func authorizationController(controller: ASAuthorizationController, didCompleteWithError error: Error) {
        let fuera = (error as? ASAuthorizationError)?.code == .canceled
        acabar(nil, error.localizedDescription, fuera ? "cancelado" : "fallo")
    }
}
