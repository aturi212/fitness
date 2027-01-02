import ActivityKit
import SwiftUI
import WidgetKit

@main
struct ONIXWidgets: WidgetBundle {
    var body: some Widget {
        EntrenoEnVivo()
        ComidaWidget()
        EntrenoWidget()
        GeneralWidget()
    }
}

struct EntrenoEnVivo: Widget {
    var body: some WidgetConfiguration {
        ActivityConfiguration(for: EntrenoAttributes.self) { c in
            EntrenoVista(e: c.state, caducada: c.isStale)
                .padding(.horizontal, 16).padding(.vertical, 11)
                .activityBackgroundTint(.fondo)
                .activitySystemActionForegroundColor(.hueso)
        } dynamicIsland: { c in
            DynamicIsland {
                DynamicIslandExpandedRegion(.bottom) {
                    EntrenoVista(e: c.state, caducada: c.isStale).padding(.horizontal, 4)
                }
            } compactLeading: {
                Marca().padding(.leading, 4)
            } compactTrailing: {
                Cuenta(e: c.state, caducada: c.isStale).font(.dato(14))
            } minimal: {
                Marca()
            }
            .keylineTint(.rojo)
        }
    }
}
