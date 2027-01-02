// El entreno en la pantalla bloqueada: datos, lógica y botones.
// Va en los dos objetivos: la app (que lo arranca y donde corren los botones,
// aunque esté cerrada) y la extensión (que solo lo dibuja).
import ActivityKit
import AppIntents
import Foundation
import UserNotifications

/// La foto que manda la web (`fotoEntreno` en index.html). Mismos nombres.
struct Entreno: Codable, Equatable {
    struct Paso: Codable, Equatable {
        var slot: Int
        var fila: Int
        var nombre: String
        var tipo: String        // fuerza · tiempo · cardio
        var ultimo: Bool        // último ejercicio de la superserie: tras él se descansa
        var cal: Bool
        var serie: Int
        var series: Int
        var descanso: Double
        var anterior: String
        var kg: Double?
        var reps: Double?
        var seg: Double?
        var conKg: Bool
        var hecha: Bool
        var tocados: [String]?  // campos cambiados con − y + en la tarjeta
    }
    struct Panel: Codable, Equatable { var pasos: [Paso] }

    var id: String
    var toques: Int             // pulsaciones hechas fuera de la app
    var actual: Int
    var paneles: [Panel]
    var fin: Double?            // fin del descanso, en milisegundos como en JS
    var total: Double
    var avisar: Bool?           // ajuste «Fin del descanso»
    var cartel: Bool?           // ajuste «Con cartel»

    var panel: Panel? { paneles.indices.contains(actual) ? paneles[actual] : nil }
    /// Hecho cuando no queda ninguna de trabajo; el calentamiento no obliga.
    var completo: Bool {
        guard let trabajo = panel?.pasos.filter({ !$0.cal }), !trabajo.isEmpty else { return false }
        return trabajo.allSatisfy(\.hecha)
    }
    /// La que toca: la primera sin hacer después de la última hecha.
    var toca: Int? {
        guard let pasos = panel?.pasos, !completo else { return nil }
        let desde = (pasos.lastIndex(where: \.hecha) ?? -1) + 1
        return pasos.indices.first { $0 >= desde && !pasos[$0].hecha }
            ?? pasos.indices.first { !pasos[$0].hecha && !pasos[$0].cal }
    }

    // MARK: Lo que hacen los botones

    mutating func marcar(ahora: Date) {
        guard let i = toca else { return }
        let paso = paneles[actual].pasos[i]
        paneles[actual].pasos[i].hecha = true
        if paso.descanso > 0, paso.ultimo || completo {
            fin = (ahora.timeIntervalSince1970 + paso.descanso) * 1000
            total = paso.descanso
        } else {
            fin = nil
        }
    }
    /// Deja el descanso y, si el ejercicio está completo, pasa al siguiente.
    mutating func seguir() {
        fin = nil
        if completo, actual + 1 < paneles.count { actual += 1 }
    }
    mutating func alargar(_ s: Double, ahora: Date) {
        fin = max(fin ?? 0, ahora.timeIntervalSince1970 * 1000) + s * 1000
        total += s
    }
    mutating func ajustar(_ campo: String, _ delta: Double) {
        guard let i = toca else { return }
        var p = paneles[actual].pasos[i]
        switch campo {
        case "kg": p.kg = max(0, (p.kg ?? 0) + delta)
        case "reps": p.reps = max(0, (p.reps ?? 0) + delta)
        default: p.seg = max(0, (p.seg ?? 0) + delta)
        }
        p.tocados = Array(Set((p.tocados ?? []) + [campo])).sorted()
        paneles[actual].pasos[i] = p
    }
}

@available(iOS 17.0, *)
struct EntrenoAttributes: ActivityAttributes {
    /// Solo lo que se ve: iOS limita esto a 4 KB.
    struct ContentState: Codable, Hashable {
        var nombre = ""
        var serie = ""
        var anterior = ""
        var hechas = 0
        var series = 0
        var tipo = "fuerza"
        var conKg = true
        var kg: Double?
        var reps: Double?
        var seg: Double?
        var inicio: Date?
        var fin: Date?
        var completo = false
        var siguiente: String?
        var siguienteInfo = ""
    }
    var id: String
}

@available(iOS 17.0, *)
extension Entreno {
    var estado: EntrenoAttributes.ContentState {
        var e = EntrenoAttributes.ContentState()
        guard let pasos = panel?.pasos, let ultimoHecho = pasos.last(where: \.hecha) ?? pasos.first else { return e }
        let p = toca.map { pasos[$0] } ?? ultimoHecho
        let suyas = pasos.filter { $0.slot == p.slot && !$0.cal }
        e.nombre = p.nombre
        e.serie = p.cal ? "Calentamiento" : p.tipo == "cardio" ? "Cardio" : "Serie \(p.serie) de \(p.series)"
        e.anterior = p.anterior
        e.hechas = suyas.filter(\.hecha).count
        e.series = suyas.count
        e.tipo = p.tipo
        e.conKg = p.conKg
        e.kg = p.kg
        e.reps = p.reps
        e.seg = p.seg
        e.completo = completo
        if let fin {
            e.fin = Date(timeIntervalSince1970: fin / 1000)
            e.inicio = e.fin?.addingTimeInterval(-max(total, 1))
        }
        if actual + 1 < paneles.count, let s = paneles[actual + 1].pasos.first(where: { !$0.cal }) {
            e.siguiente = s.nombre
            let cuantas = s.tipo == "cardio" ? "" : s.series == 1 ? "1 serie" : "\(s.series) series"
            e.siguienteInfo = ["Ejercicio \(actual + 2) de \(paneles.count)", cuantas,
                               s.anterior.isEmpty ? "" : "anterior \(s.anterior)"]
                .filter { !$0.isEmpty }.joined(separator: " · ")
        }
        return e
    }
}

/// Guarda el entreno y mantiene al día la tarjeta. Siempre en el proceso de la app.
@available(iOS 17.0, *)
@MainActor
enum EntrenoVivo {
    nonisolated static let cambio = Notification.Name("EntrenoCambiado")
    private static let clave = "entreno_vivo_v1"
    private static let mostrado = "entreno_mostrado_v1"

    static func leer() -> Entreno? {
        UserDefaults.standard.data(forKey: clave).flatMap { try? JSONDecoder().decode(Entreno.self, from: $0) }
    }
    private static func guardar(_ e: Entreno) {
        UserDefaults.standard.set(try? JSONEncoder().encode(e), forKey: clave)
    }

    /// Desde la web. Si fuera se ha pulsado algo que ella no sabe, no se pisa:
    /// se le devuelve lo que hay.
    static func poner(_ e: Entreno) async -> Entreno? {
        if let hay = leer(), hay.id == e.id, hay.toques > e.toques { return hay }
        guardar(e)
        await pintar(e)
        return nil
    }

    static func quitar() async {
        UserDefaults.standard.removeObject(forKey: clave)
        UserDefaults.standard.removeObject(forKey: mostrado)
        for a in Activity<EntrenoAttributes>.activities { await a.end(nil, dismissalPolicy: .immediate) }
    }

    /// Desde un botón de la tarjeta.
    static func tocar(_ hacer: (inout Entreno) -> Void) async {
        guard var e = leer() else { await quitar(); return }
        let finAntes = e.fin
        hacer(&e)
        e.toques += 1
        guardar(e)
        // Cambie o no la hora, un aviso ya entregado sobra: se está mirando la tarjeta
        if e.fin != finAntes { AvisoDescanso.poner(e.avisar == false ? nil : e.fin, cartel: e.cartel == true) }
        else { UNUserNotificationCenter.current().removeDeliveredNotifications(withIdentifiers: ["1"]) }
        NotificationCenter.default.post(name: cambio, object: nil)
        await pintar(e)
    }

    private static func pintar(_ e: Entreno) async {
        let fin = e.estado.fin
        // Al caducar, iOS redibuja la tarjeta y se ve ya la serie que toca
        let contenido = ActivityContent(state: e.estado, staleDate: fin.flatMap { $0 > Date() ? $0 : nil })
        var viva = false
        for a in Activity<EntrenoAttributes>.activities {
            if a.attributes.id == e.id, a.activityState == .active || a.activityState == .stale {
                viva = true
                await a.update(contenido)
            } else {
                await a.end(nil, dismissalPolicy: .immediate)
            }
        }
        // Si la quitó con el dedo, no se le vuelve a poner en este entreno
        guard !viva, UserDefaults.standard.string(forKey: mostrado) != e.id,
              ActivityAuthorizationInfo().areActivitiesEnabled else { return }
        do {
            _ = try Activity.request(attributes: EntrenoAttributes(id: e.id), content: contenido)
            UserDefaults.standard.set(e.id, forKey: mostrado)
        } catch {
            print("Entreno en vivo: \(error)")
        }
    }
}

/// El aviso de fin de descanso con el móvil bloqueado. Hay uno solo, y no se queda
/// guardado: se quita en cuanto se toca la tarjeta, se abre la app o empieza otro.
enum AvisoDescanso {
    private static let id = "1"
    static func poner(_ fin: Double?, cartel: Bool) {
        let centro = UNUserNotificationCenter.current()
        centro.removePendingNotificationRequests(withIdentifiers: [id])
        centro.removeDeliveredNotifications(withIdentifiers: [id])
        guard let fin else { return }
        let faltan = fin / 1000 - Date().timeIntervalSince1970
        guard faltan > 0 else { return }
        let c = UNMutableNotificationContent()
        // Sin texto, iOS no enseña cartel ni guarda nada. El sonido es un silencio:
        // con él el móvil vibra y no corta la música.
        if cartel {
            c.title = "Descanso terminado"
            c.body = "Vamos a por la siguiente serie."
        }
        c.sound = UNNotificationSound(named: UNNotificationSoundName("silencio.wav"))
        centro.add(UNNotificationRequest(identifier: id, content: c,
            trigger: UNTimeIntervalNotificationTrigger(timeInterval: faltan, repeats: false)))
    }
}

// MARK: Botones

@available(iOS 17.0, *)
struct SerieHechaIntent: LiveActivityIntent {
    static let title: LocalizedStringResource = "Serie hecha"
    static let isDiscoverable = false
    func perform() async throws -> some IntentResult {
        await EntrenoVivo.tocar { $0.marcar(ahora: Date()) }
        return .result()
    }
}

@available(iOS 17.0, *)
struct SeguirIntent: LiveActivityIntent {
    static let title: LocalizedStringResource = "Seguir"
    static let isDiscoverable = false
    func perform() async throws -> some IntentResult {
        await EntrenoVivo.tocar { $0.seguir() }
        return .result()
    }
}

@available(iOS 17.0, *)
struct AlargarIntent: LiveActivityIntent {
    static let title: LocalizedStringResource = "Alargar el descanso"
    static let isDiscoverable = false
    func perform() async throws -> some IntentResult {
        await EntrenoVivo.tocar { $0.alargar(15, ahora: Date()) }
        return .result()
    }
}

@available(iOS 17.0, *)
struct AjustarIntent: LiveActivityIntent {
    static let title: LocalizedStringResource = "Ajustar la serie"
    static let isDiscoverable = false
    @Parameter(title: "Campo") var campo: String
    @Parameter(title: "Cambio") var delta: Double
    init() {}
    init(_ campo: String, _ delta: Double) {
        self.campo = campo
        self.delta = delta
    }
    func perform() async throws -> some IntentResult {
        let (c, d) = (campo, delta)
        await EntrenoVivo.tocar { $0.ajustar(c, d) }
        return .result()
    }
}
