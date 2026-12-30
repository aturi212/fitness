// Los tres widgets de inicio (dibujo y datos, en Inicio.swift).
import SwiftUI
import WidgetKit

struct Momento: TimelineEntry {
    let date: Date
    let v: VistaDia
}

struct Horario: TimelineProvider {
    private static let ejemplo = VistaDia(
        dia: .init(estado: "toca", nombre: "Torso", corto: "6 ejercicios", largo: "6 ejercicios · 18 series"),
        comida: [0.62, 0.45, 0.38, 0.5], sueno: 84, pasos: 6420, objetivo: 10000)

    func placeholder(in context: Context) -> Momento { Momento(date: Date(), v: Self.ejemplo) }
    func getSnapshot(in context: Context, completion: @escaping (Momento) -> Void) {
        let ahora = Date()
        let v = context.isPreview ? Self.ejemplo : Compartido.leer()?.ver(Compartido.iso(ahora)) ?? VistaDia()
        completion(Momento(date: ahora, v: v))
    }
    func getTimeline(in context: Context, completion: @escaping (Timeline<Momento>) -> Void) {
        Task {
            let ahora = Date(), foto = Compartido.leer()
            let pasos = await Compartido.pasosHoy()
            // A medianoche cambia el día aunque iOS tarde en volver a preguntar
            let manana = Calendar.current.startOfDay(for: ahora.addingTimeInterval(26 * 3600 - ahora.timeIntervalSince(Calendar.current.startOfDay(for: ahora))))
            let entradas = [
                Momento(date: ahora, v: foto?.ver(Compartido.iso(ahora), pasosAhora: pasos) ?? VistaDia(pasos: pasos)),
                Momento(date: manana, v: foto?.ver(Compartido.iso(manana)) ?? VistaDia()),
            ]
            completion(Timeline(entries: entradas, policy: .after(ahora.addingTimeInterval(30 * 60))))
        }
    }
}

struct ComidaWidget: Widget {
    var body: some WidgetConfiguration {
        StaticConfiguration(kind: "comida", provider: Horario()) { ComidaVista(v: $0.v) }
            .configurationDisplayName("Comida")
            .description("Cómo vas hoy. Toca para apuntar lo que comes.")
            .supportedFamilies([.systemSmall, .accessoryCircular])
            .contentMarginsDisabled()
    }
}

struct ComidaVista: View {
    @Environment(\.widgetFamily) private var familia
    let v: VistaDia
    var body: some View {
        Group {
            if familia == .accessoryCircular {
                ZStack {
                    AccessoryWidgetBackground()
                    Image(systemName: "fork.knife").font(.system(size: 22, weight: .semibold))
                }
            } else {
                Rueda(comida: v.comida).padding(12)
            }
        }
        .containerBackground(for: .widget) { Color.fondo }
        .widgetURL(URL(string: "io.github.aturi212.fitness://comida"))
        .accessibilityLabel("Apuntar comida")
    }
}

struct EntrenoWidget: Widget {
    var body: some WidgetConfiguration {
        StaticConfiguration(kind: "hoy", provider: Horario()) { m in
            EntrenoHoy(v: m.v).padding(15)
                .containerBackground(for: .widget) { Color.fondo }
                .widgetURL(URL(string: "io.github.aturi212.fitness://hoy"))
        }
        .configurationDisplayName("Entreno de hoy")
        .description("Lo que toca hoy, con tu sueño y tus pasos.")
        .supportedFamilies([.systemSmall])
        .contentMarginsDisabled()
    }
}

struct GeneralWidget: Widget {
    var body: some WidgetConfiguration {
        StaticConfiguration(kind: "general", provider: Horario()) { m in
            GeneralVista(v: m.v)
                .containerBackground(for: .widget) { Color.fondo }
                .widgetURL(URL(string: "io.github.aturi212.fitness://hoy"))
        }
        .configurationDisplayName("ONIX")
        .description("Tu entreno y tu comida de hoy.")
        .supportedFamilies([.systemMedium])
        .contentMarginsDisabled()
    }
}
