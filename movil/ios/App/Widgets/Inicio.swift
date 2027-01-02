// Los widgets de la pantalla de inicio: datos y dibujo. Va en la app (que manda
// los datos y donde corre el botón) y en la extensión (que los dibuja).
import AppIntents
import HealthKit
import Security
import SwiftUI
import WidgetKit

/// Lo que manda la web (`fotoWidgets` en index.html). Mismos nombres.
struct FotoWidgets: Codable, Equatable {
    struct Dia: Codable, Equatable {
        var estado: String      // toca · descanso · hecho
        var nombre: String
        var corto: String       // «A las 18:30», «Mañana: Pierna» o nada
        var largo: String       // lo mismo, para el ancho
    }
    var dias: [String: Dia]     // de hoy a dentro de una semana
    var fecha: String           // de cuándo son comida, sueño y pasos
    var comida: [Double]        // proteína, hidratos, grasa y fibra, de 0 a 1
    var sueno: Int?
    var pasos: Double?
    var objetivo: Double

    /// Lo que se ve un día. Si la app no se ha abierto hoy, lo de ayer no vale.
    func ver(_ iso: String, pasosAhora: Double? = nil) -> VistaDia {
        let suyo = iso == fecha
        return VistaDia(dia: dias[iso], comida: suyo ? comida : [0, 0, 0, 0], sueno: suyo ? sueno : nil,
                        pasos: pasosAhora ?? (suyo ? pasos : nil), objetivo: max(1, objetivo))
    }
}

struct VistaDia: Equatable {
    var dia: FotoWidgets.Dia?
    var comida: [Double] = [0, 0, 0, 0]
    var sueno: Int?
    var pasos: Double?
    var objetivo: Double = 10000
}

/// La app y los widgets son dos programas: se pasan la foto por el llavero que
/// comparten (`keychain-access-groups`). Es el primer grupo de los dos, así que
/// no hace falta nombrarlo. Se queda en el móvil.
enum Compartido {
    private static let base: [String: Any] = [
        kSecClass as String: kSecClassGenericPassword,
        kSecAttrService as String: "onix.widgets",
        kSecAttrAccount as String: "foto",
    ]
    @discardableResult
    static func guardar(_ d: Data) -> OSStatus {
        let r = SecItemUpdate(base as CFDictionary, [kSecValueData as String: d] as CFDictionary)
        guard r == errSecItemNotFound else { return r }
        var nuevo = base
        nuevo[kSecValueData as String] = d
        // Con el móvil bloqueado los widgets también se dibujan
        nuevo[kSecAttrAccessible as String] = kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly
        return SecItemAdd(nuevo as CFDictionary, nil)
    }
    static func leer() -> FotoWidgets? {
        var q = base
        q[kSecReturnData as String] = true
        var d: CFTypeRef?
        guard SecItemCopyMatching(q as CFDictionary, &d) == errSecSuccess, let d = d as? Data else { return nil }
        return try? JSONDecoder().decode(FotoWidgets.self, from: d)
    }
    static func borrar() { SecItemDelete(base as CFDictionary) }

    static func iso(_ d: Date) -> String {
        let c = Calendar(identifier: .gregorian).dateComponents([.year, .month, .day], from: d)
        return String(format: "%04d-%02d-%02d", c.year!, c.month!, c.day!)
    }

    /// Los pasos de ahora mismo, sin esperar a que se abra la app. Con el móvil
    /// bloqueado Salud no contesta: se queda lo último que mandó ella.
    static func pasosHoy() async -> Double? {
        guard HKHealthStore.isHealthDataAvailable() else { return nil }
        let desde = Calendar.current.startOfDay(for: Date())
        let q = HKStatisticsQueryDescriptor(
            predicate: .quantitySample(type: HKQuantityType(.stepCount), predicate: HKQuery.predicateForSamples(withStart: desde, end: nil)),
            options: .cumulativeSum)
        return try? await q.result(for: HKHealthStore())?.sumQuantity()?.doubleValue(for: .count())
    }
}

/// El botón de entrenar. Corre en la app: si acaba de arrancar, lo recoge al cargar.
enum AbrirDesdeWidget {
    static let aviso = Notification.Name("AbrirDesdeWidget")
    @MainActor static var pendiente: String?
}

@available(iOS 17.0, *)
struct EntrenarIntent: AppIntent {
    static let title: LocalizedStringResource = "Entrenar"
    static let isDiscoverable = false
    static let openAppWhenRun = true
    @MainActor func perform() async throws -> some IntentResult {
        AbrirDesdeWidget.pendiente = "entrenar"
        NotificationCenter.default.post(name: AbrirDesdeWidget.aviso, object: nil)
        return .result()
    }
}

// MARK: Dibujo

extension Color {
    static let verde = Color(red: 127 / 255, green: 176 / 255, blue: 105 / 255)
    static let ambar = Color(red: 217 / 255, green: 164 / 255, blue: 65 / 255)
    static let malo = Color(red: 229 / 255, green: 87 / 255, blue: 79 / 255)
}

struct Aro: View {
    let q: Double
    let color: Color
    let grosor: CGFloat
    var claro: Color?       // hacia dónde se aclara el trazo
    var fondo = Color(red: 38 / 255, green: 36 / 255, blue: 33 / 255)
    var body: some View {
        ZStack {
            Circle().stroke(fondo, lineWidth: grosor)
            if q > 0 {
                Circle().trim(from: 0, to: min(1, q))
                    // El degradado va antes del giro: arriba en color, abajo claro
                    .stroke(LinearGradient(colors: [color, claro ?? color], startPoint: .topTrailing, endPoint: .bottomLeading),
                            style: StrokeStyle(lineWidth: grosor, lineCap: .round))
                    .rotationEffect(.degrees(-90))
            }
        }
        .padding(grosor / 2)
    }
}

/// La rueda de Tu dieta, con el «+» en el centro
struct Rueda: View {
    let comida: [Double]
    private static func rgb(_ h: Int) -> Color {
        Color(red: Double(h >> 16 & 255) / 255, green: Double(h >> 8 & 255) / 255, blue: Double(h & 255) / 255)
    }
    private static let colores = [Color.rojo, rgb(0xF2B23C), rgb(0x5E9BE8), rgb(0x35C2B0)]
    private static let claros = [rgb(0xE8473F), rgb(0xFFC860), rgb(0x86B8F7), rgb(0x5FE0CF)]
    var body: some View {
        GeometryReader { g in
            let l = min(g.size.width, g.size.height), u = l / 157
            ZStack {
                ForEach(0..<4, id: \.self) { i in
                    Aro(q: comida.indices.contains(i) ? comida[i] : 0, color: Self.colores[i], grosor: 9 * u,
                        claro: Self.claros[i], fondo: Self.colores[i].opacity(0.17))
                        .padding(CGFloat(i) * 12 * u)
                }
                Circle()
                    .fill(RadialGradient(colors: [Self.rgb(0xE23A33), Self.rgb(0xB01A16)],
                                         center: UnitPoint(x: 0.38, y: 0.28), startRadius: 0, endRadius: 46 * u))
                    .frame(width: 54 * u, height: 54 * u)
                Image(systemName: "plus").font(.system(size: 25 * u, weight: .bold)).foregroundStyle(.white)
            }
            .frame(width: l, height: l)
            .position(x: g.size.width / 2, y: g.size.height / 2)
        }
        .aspectRatio(1, contentMode: .fit)
        .accessibilityElement()
        .accessibilityLabel("Apuntar comida")
    }
}

/// Un resplandor cálido detrás de la rueda, casi negro
struct FondoComida: View {
    var body: some View {
        ZStack {
            Color.fondo
            RadialGradient(colors: [Color(red: 35 / 255, green: 26 / 255, blue: 23 / 255), .fondo],
                           center: .center, startRadius: 0, endRadius: 105)
        }
    }
}

struct SuenoPasos: View {
    let v: VistaDia
    private var color: Color {
        guard let p = v.sueno else { return .gris }
        return p > 80 ? .verde : p > 60 ? .ambar : .malo
    }
    private var pasos: String {
        // A mano: en español iOS no pone el punto hasta los 10.000
        guard let n = v.pasos.map({ Int($0) }) else { return "–" }
        return n < 1000 ? "\(n)" : "\(n / 1000)." + String(format: "%03d", n % 1000)
    }
    var body: some View {
        let q = (v.pasos ?? 0) / v.objetivo
        HStack(spacing: 13) {
            HStack(spacing: 5) {
                Image(systemName: "moon.fill").font(.system(size: 11)).foregroundStyle(Color.gris)
                Text(v.sueno.map(String.init) ?? "–").foregroundStyle(color)
            }
            .accessibilityElement().accessibilityLabel(v.sueno.map { "Sueño, \($0) puntos" } ?? "Sueño, sin datos")
            HStack(spacing: 5) {
                Aro(q: q, color: q >= 1 ? .verde : .hueso, grosor: 2.6, fondo: .tecla).frame(width: 14, height: 14)
                Text(pasos).foregroundStyle(Color.hueso)
            }
            .accessibilityElement().accessibilityLabel("\(pasos) pasos")
        }
        .font(.dato(13)).lineLimit(1).minimumScaleFactor(0.7)
    }
}

@available(iOS 17.0, *)
struct EntrenoHoy: View {
    let v: VistaDia
    var ancho = false

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            SuenoPasos(v: v)
            Spacer(minLength: 4)
            Text((v.dia?.nombre ?? "Hoy").uppercased()).font(.titular(ancho ? 37 : 33)).foregroundStyle(Color.hueso)
                .lineLimit(2).minimumScaleFactor(0.5).lineSpacing(-4)
            if let d = v.dia, !d.corto.isEmpty {
                Text(ancho ? d.largo : d.corto).font(.texto(12)).foregroundStyle(Color.gris)
                    .lineLimit(1).minimumScaleFactor(0.75).padding(.top, 5)
            }
            Spacer(minLength: 4)
            boton
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .leading)
    }

    @ViewBuilder private var boton: some View {
        if v.dia?.estado == "hecho" {
            Text("Hecho ✓").font(.texto(15)).foregroundStyle(Color.verde)
                .frame(maxWidth: .infinity).frame(height: 36).background(Color.caja, in: Capsule())
        } else {
            let descanso = v.dia?.estado == "descanso"
            Boton(texto: descanso ? "Entrenar igual" : "Entrenar", intent: EntrenarIntent(), fondo: descanso ? .tecla : .rojo)
        }
    }
}

@available(iOS 17.0, *)
struct GeneralVista: View {
    let v: VistaDia
    var body: some View {
        HStack(spacing: 16) {
            EntrenoHoy(v: v, ancho: true).padding(.leading, 6).padding(.vertical, 5)
            Link(destination: URL(string: "io.github.aturi212.fitness://comida")!) { Rueda(comida: v.comida) }
        }
        .padding(12)
    }
}
