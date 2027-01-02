// Puente entre la web y el entreno de la pantalla bloqueada (Widgets/Entreno.swift).
import Capacitor
import ActivityKit
import SwiftUI
import WidgetKit

class PuenteViewController: CAPBridgeViewController {
    override func capacitorDidLoad() {
        bridge?.registerPluginInstance(EntrenoPlugin())
        bridge?.registerPluginInstance(SaludPlugin())
        bridge?.registerPluginInstance(VozPlugin())
        bridge?.registerPluginInstance(CuentaPlugin())
        bridge?.registerPluginInstance(RelojPlugin())
    }
}

@objc(EntrenoPlugin)
class EntrenoPlugin: CAPPlugin, CAPBridgedPlugin {
    let identifier = "EntrenoPlugin"
    let jsName = "Entreno"
    let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "poner", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "quitar", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "leer", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "avisar", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "widgets", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "probar", returnType: CAPPluginReturnPromise),
    ]

    override func load() {
        // Los widgets abren `io.github.aturi212.fitness://comida` o `://hoy`
        NotificationCenter.default.addObserver(forName: .capacitorOpenURL, object: nil, queue: .main) { [weak self] n in
            guard let url = (n.object as? [String: Any])?["url"] as? URL, url.scheme == "io.github.aturi212.fitness" else { return }
            self?.notifyListeners("abrir", data: ["que": url.host ?? ""], retainUntilConsumed: true)
        }
        // Y el botón de entrenar llega por aquí, antes o después de cargar esto
        let recoger: @MainActor () -> Void = { [weak self] in
            guard let que = AbrirDesdeWidget.pendiente else { return }
            AbrirDesdeWidget.pendiente = nil
            self?.notifyListeners("abrir", data: ["que": que], retainUntilConsumed: true)
        }
        NotificationCenter.default.addObserver(forName: AbrirDesdeWidget.aviso, object: nil, queue: .main) { _ in Task { @MainActor in recoger() } }
        Task { @MainActor in recoger() }
        guard #available(iOS 17.0, *) else { return }
        NotificationCenter.default.addObserver(forName: EntrenoVivo.cambio, object: nil, queue: .main) { [weak self] _ in
            Task { @MainActor in
                if let json = Self.json(EntrenoVivo.leer()) { self?.notifyListeners("cambio", data: ["json": json]) }
            }
        }
    }

    private static func json(_ e: Entreno?) -> String? {
        e.flatMap { try? JSONEncoder().encode($0) }.flatMap { String(data: $0, encoding: .utf8) }
    }

    // De uno en uno y en orden: un «quitar» no puede adelantar a un «poner»
    @MainActor private static var turno: Task<Void, Never>?
    private func enOrden(_ hacer: @escaping @MainActor () async -> Void) {
        Task { @MainActor in
            let antes = Self.turno
            Self.turno = Task { @MainActor in await antes?.value; await hacer() }
        }
    }

    @objc func poner(_ call: CAPPluginCall) {
        guard #available(iOS 17.0, *) else { call.resolve(); return }
        let e: Entreno
        do { e = try JSONDecoder().decode(Entreno.self, from: Data((call.getString("json") ?? "").utf8)) }
        catch { call.reject("Entreno ilegible: \(error)"); return }
        enOrden {
            let otro = Self.json(await EntrenoVivo.poner(e))
            call.resolve(otro.map { ["json": $0] } ?? [:])
        }
    }

    @objc func quitar(_ call: CAPPluginCall) {
        guard #available(iOS 17.0, *) else { call.resolve(); return }
        enOrden { await EntrenoVivo.quitar(); call.resolve() }
    }

    @objc func leer(_ call: CAPPluginCall) {
        guard #available(iOS 17.0, *) else { call.resolve(); return }
        enOrden { call.resolve(Self.json(EntrenoVivo.leer()).map { ["json": $0] } ?? [:]) }
    }

    /// La foto para los widgets de inicio; vacía al salir de la cuenta
    @objc func widgets(_ call: CAPPluginCall) {
        let json = call.getString("json") ?? ""
        if json.isEmpty { Compartido.borrar() }
        else if (try? JSONDecoder().decode(FotoWidgets.self, from: Data(json.utf8))) == nil { call.reject("Foto ilegible"); return }
        let r = json.isEmpty ? errSecSuccess : Compartido.guardar(Data(json.utf8))
        WidgetCenter.shared.reloadAllTimelines()
        if r == errSecSuccess { call.resolve() } else { call.reject("Llavero: \(r)") }
    }

    /// Fin del descanso; sin `fin`, lo quita
    @objc func avisar(_ call: CAPPluginCall) {
        AvisoDescanso.poner(call.getDouble("fin"), cartel: call.getBool("cartel") ?? false)
        call.resolve()
    }

    /// Solo en la prueba del simulador: pulsa un botón como si se tocara la
    /// tarjeta y guarda una imagen de cómo queda.
    @objc func probar(_ call: CAPPluginCall) {
        #if DEBUG
        guard #available(iOS 17.0, *) else { call.resolve(); return }
        let boton = call.getString("boton") ?? ""
        let imagen = call.getString("imagen")
        let caducada = call.getBool("caducada") ?? false
        enOrden {
            switch boton {
            case "serie": _ = try? await SerieHechaIntent().perform()
            case "seguir": _ = try? await SeguirIntent().perform()
            case "alargar": _ = try? await AlargarIntent().perform()
            case "kg": _ = try? await AjustarIntent("kg", 2.5).perform()
            default: break
            }
            var datos: [String: Any] = ["vivas": Activity<EntrenoAttributes>.activities.count]
            if let imagen, let e = EntrenoVivo.leer() { datos["alto"] = Self.dibujar(e, imagen, caducada) }
            // Los widgets de inicio, dibujados con lo que manda la web
            if let json = call.getString("widgets"), let f = try? JSONDecoder().decode(FotoWidgets.self, from: Data(json.utf8)) {
                let v = f.ver(f.fecha)
                Self.imagen(Rueda(comida: v.comida).padding(12).frame(width: 170, height: 170).background(FondoComida()), "v6-comida")
                Self.imagen(EntrenoHoy(v: v).padding(15).frame(width: 170, height: 170), "v7-entreno")
                Self.imagen(GeneralVista(v: v).frame(width: 364, height: 170), "v8-general")
                datos["widgets"] = v.dia?.estado ?? "sin día"
            }
            call.resolve(datos)
        }
        #else
        call.unavailable()
        #endif
    }

    #if DEBUG
    @available(iOS 17.0, *)
    @MainActor private static func dibujar(_ e: Entreno, _ nombre: String, _ caducada: Bool) -> Double {
        let ext = Bundle.main.builtInPlugInsURL?.appendingPathComponent("Widgets.appex")
        for l in ["ONIXTitular", "ONIXDato", "ONIXTexto"] {
            if let u = ext?.appendingPathComponent("\(l).ttf") { CTFontManagerRegisterFontsForURL(u as CFURL, .process, nil) }
        }
        return imagen(EntrenoVista(e: e.estado, caducada: caducada)
            .padding(.horizontal, 16).padding(.vertical, 11).frame(width: 371), nombre)
    }
    @available(iOS 17.0, *)
    @discardableResult
    @MainActor private static func imagen(_ v: some View, _ nombre: String) -> Double {
        let r = ImageRenderer(content: v.background(Color.fondo))
        r.scale = 2
        guard let img = r.uiImage else { return 0 }
        let docs = FileManager.default.urls(for: .documentDirectory, in: .userDomainMask)[0]
        try? img.pngData()?.write(to: docs.appendingPathComponent("\(nombre).png"))
        return img.size.height
    }
    #endif
}
