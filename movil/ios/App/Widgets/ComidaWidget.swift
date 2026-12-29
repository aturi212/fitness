// Widget de inicio y de pantalla bloqueada: abre la app en «apuntar comida».
import SwiftUI
import WidgetKit

struct Fija: TimelineEntry { let date = Date() }

struct SiempreIgual: TimelineProvider {
    func placeholder(in context: Context) -> Fija { Fija() }
    func getSnapshot(in context: Context, completion: @escaping (Fija) -> Void) { completion(Fija()) }
    func getTimeline(in context: Context, completion: @escaping (Timeline<Fija>) -> Void) {
        completion(Timeline(entries: [Fija()], policy: .never))
    }
}

struct ComidaWidget: Widget {
    var body: some WidgetConfiguration {
        StaticConfiguration(kind: "comida", provider: SiempreIgual()) { _ in ComidaVista() }
            .configurationDisplayName("Apuntar comida")
            .description("Abre ONIX listo para apuntar lo que comes.")
            .supportedFamilies([.systemSmall, .accessoryCircular])
    }
}

struct ComidaVista: View {
    @Environment(\.widgetFamily) private var familia
    var body: some View {
        Group {
            if familia == .accessoryCircular {
                ZStack {
                    AccessoryWidgetBackground()
                    Image(systemName: "fork.knife").font(.system(size: 22, weight: .semibold))
                }
            } else {
                VStack(alignment: .leading, spacing: 0) {
                    HStack {
                        Marca()
                        Spacer()
                        Image(systemName: "plus").font(.system(size: 17, weight: .bold)).foregroundStyle(Color.hueso)
                            .frame(width: 38, height: 38).background(Color.rojo, in: Circle())
                    }
                    Spacer()
                    Text("APUNTAR\nCOMIDA").font(.titular(29)).foregroundStyle(Color.hueso)
                }
                .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .leading)
            }
        }
        .containerBackground(for: .widget) { Color.fondo }
        .widgetURL(URL(string: "io.github.aturi212.fitness://comida"))
        .accessibilityLabel("Apuntar comida")
    }
}
