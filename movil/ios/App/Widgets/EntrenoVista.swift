// Cómo se ve el entreno: pantalla bloqueada (tope de iOS: 160 puntos de alto) e isla.
import ActivityKit
import AppIntents
import SwiftUI
import WidgetKit

extension Color {
    static let fondo = Color(red: 11 / 255, green: 11 / 255, blue: 10 / 255)
    static let hueso = Color(red: 236 / 255, green: 232 / 255, blue: 225 / 255)
    static let rojo = Color(red: 200 / 255, green: 35 / 255, blue: 30 / 255)
    static let rojoClaro = Color(red: 240 / 255, green: 86 / 255, blue: 79 / 255)
    static let gris = Color(red: 163 / 255, green: 158 / 255, blue: 149 / 255)
    static let caja = Color(red: 34 / 255, green: 33 / 255, blue: 31 / 255)
    static let tecla = Color(red: 51 / 255, green: 49 / 255, blue: 46 / 255)
}

extension Font {
    static func titular(_ t: CGFloat) -> Font { .custom("ONIXTitular-Regular", fixedSize: t) }
    static func dato(_ t: CGFloat) -> Font { .custom("ONIXDato-Regular", fixedSize: t) }
    static func texto(_ t: CGFloat) -> Font { .custom("ONIXTexto-Regular", fixedSize: t) }
}

struct Marca: View {
    var body: some View {
        HStack(spacing: 2) {
            Barra().fill(Color.hueso).frame(width: 9, height: 13)
            Barra().fill(Color.rojo).frame(width: 9, height: 13)
        }
        .accessibilityLabel("ONIX")
    }
    struct Barra: Shape {
        func path(in r: CGRect) -> Path {
            Path { p in
                p.move(to: CGPoint(x: r.width * 0.36, y: 0))
                p.addLine(to: CGPoint(x: r.width, y: 0))
                p.addLine(to: CGPoint(x: r.width * 0.64, y: r.height))
                p.addLine(to: CGPoint(x: 0, y: r.height))
                p.closeSubpath()
            }
        }
    }
}

@available(iOS 17.0, *)
struct Boton<I: AppIntent>: View {
    let texto: String
    let intent: I
    var fondo = Color.rojo
    var color = Color.hueso
    var body: some View {
        Button(intent: intent) {
            Text(texto).font(.texto(15)).foregroundStyle(color)
                .frame(maxWidth: .infinity).frame(height: 36)
                .background(fondo, in: Capsule())
        }
        .buttonStyle(.plain)
    }
}

@available(iOS 17.0, *)
struct Ajuste: View {
    let campo: String
    let unidad: String
    let valor: Double?
    let paso: Double
    private func tecla(_ s: String, _ d: Double, _ voz: String) -> some View {
        Button(intent: AjustarIntent(campo, d)) {
            Text(s).font(.texto(20)).foregroundStyle(Color.hueso)
                .frame(width: 40, height: 32)
                .background(Color.tecla, in: RoundedRectangle(cornerRadius: 9))
        }
        .buttonStyle(.plain)
        .accessibilityLabel(voz)
    }
    var body: some View {
        HStack(spacing: 0) {
            tecla("−", -paso, "Menos \(unidad)")
            Spacer(minLength: 0)
            HStack(alignment: .firstTextBaseline, spacing: 3) {
                Text(valor.map { $0.formatted(.number.precision(.fractionLength(0...2)).locale(Locale(identifier: "es"))) } ?? "—")
                    .font(.dato(18)).foregroundStyle(Color.hueso)
                Text(unidad).font(.texto(11)).foregroundStyle(Color.gris)
            }
            .lineLimit(1).minimumScaleFactor(0.7)
            Spacer(minLength: 0)
            tecla("+", paso, "Más \(unidad)")
        }
        .padding(3)
        .background(Color.caja, in: RoundedRectangle(cornerRadius: 12))
    }
}

@available(iOS 17.0, *)
struct EntrenoVista: View {
    let e: EntrenoAttributes.ContentState
    let caducada: Bool
    var ahora = Date()

    private var descansa: Bool { !caducada && (e.fin.map { $0 > ahora } ?? false) }

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            if descansa, let inicio = e.inicio, let fin = e.fin { descanso(inicio, fin) }
            else if e.completo { completo }
            else { serie }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
    }

    private func nombre(_ t: String) -> some View {
        Text(t.uppercased()).font(.titular(25)).foregroundStyle(Color.hueso)
            .lineLimit(1).minimumScaleFactor(0.6)
    }
    private var rayas: some View {
        HStack(spacing: 4) {
            ForEach(0..<min(e.series, 8), id: \.self) { i in
                Capsule().fill(i < e.hechas ? Color.hueso : i == e.hechas ? Color.rojo : Color.tecla)
                    .frame(width: 16, height: 5)
            }
        }
        .accessibilityLabel("\(e.hechas) de \(e.series) series hechas")
    }
    private func detalle(_ s: String, _ claro: String = "") -> Text {
        Text(s).foregroundStyle(Color.gris) + Text(claro).foregroundStyle(Color.hueso)
    }

    private var serie: some View {
        VStack(alignment: .leading, spacing: 8) {
            HStack { nombre(e.nombre); Spacer(minLength: 8); rayas }
            HStack {
                Text(e.serie).foregroundStyle(Color.hueso)
                Spacer(minLength: 8)
                if !e.anterior.isEmpty { detalle("Anterior ", e.anterior) }
            }
            .font(.texto(13)).lineLimit(1)
            if e.tipo != "cardio" {
                HStack(spacing: 8) {
                    if e.tipo == "tiempo" {
                        Ajuste(campo: "seg", unidad: "seg", valor: e.seg, paso: 5)
                    } else {
                        if e.conKg { Ajuste(campo: "kg", unidad: "kg", valor: e.kg, paso: 2.5) }
                        Ajuste(campo: "reps", unidad: "reps", valor: e.reps, paso: 1)
                    }
                }
            }
            Boton(texto: e.tipo == "cardio" ? "Hecho" : "Serie hecha", intent: SerieHechaIntent())
        }
    }

    private func descanso(_ inicio: Date, _ fin: Date) -> some View {
        VStack(alignment: .leading, spacing: 13) {
            HStack(alignment: .top) {
                VStack(alignment: .leading, spacing: 7) {
                    nombre(e.completo ? e.siguiente ?? e.nombre : e.nombre)
                    Group {
                        if !e.completo {
                            detalle("Toca ", e.serie.prefix(1).lowercased() + e.serie.dropFirst())
                                + detalle(e.anterior.isEmpty ? "" : " · anterior ", e.anterior)
                        } else if e.siguiente != nil {
                            detalle(e.siguienteInfo)
                        } else {
                            detalle("Era la última. Abre la app para guardar.")
                        }
                    }
                    .font(.texto(13)).lineLimit(1).minimumScaleFactor(0.75)
                }
                Spacer(minLength: 8)
                Text(timerInterval: inicio...fin, countsDown: true)
                    .font(.dato(38)).monospacedDigit().foregroundStyle(Color.hueso)
                    .multilineTextAlignment(.trailing).frame(width: 112, alignment: .trailing)
                    .lineLimit(1).minimumScaleFactor(0.6)
            }
            ProgressView(timerInterval: inicio...fin, countsDown: false) { EmptyView() } currentValueLabel: { EmptyView() }
                .progressViewStyle(.linear).tint(.rojo)
            HStack(spacing: 8) {
                Boton(texto: "+15 s", intent: AlargarIntent(), fondo: .tecla)
                if !(e.completo && e.siguiente == nil) {
                    Boton(texto: e.completo ? "Pasar al siguiente" : "Empezar serie",
                          intent: SeguirIntent(), fondo: .hueso, color: .fondo)
                }
            }
        }
    }

    private var completo: some View {
        VStack(alignment: .leading, spacing: 14) {
            HStack {
                (detalle("", e.nombre) + detalle(" · completado")).font(.texto(13)).lineLimit(1)
                Spacer(minLength: 8)
                rayas
            }
            if let siguiente = e.siguiente {
                VStack(alignment: .leading, spacing: 7) {
                    nombre(siguiente)
                    detalle(e.siguienteInfo).font(.texto(13)).lineLimit(1).minimumScaleFactor(0.75)
                }
                Boton(texto: "Pasar al siguiente", intent: SeguirIntent())
            } else {
                VStack(alignment: .leading, spacing: 7) {
                    nombre("Entreno completo")
                    detalle("Toca aquí para terminar y guardarlo.").font(.texto(13))
                }
            }
        }
    }
}

@available(iOS 17.0, *)
struct Cuenta: View {
    let e: EntrenoAttributes.ContentState
    let caducada: Bool
    var body: some View {
        if !caducada, let inicio = e.inicio, let fin = e.fin, fin > Date() {
            Text(timerInterval: inicio...fin, countsDown: true)
                .monospacedDigit().foregroundStyle(Color.rojoClaro)
                .multilineTextAlignment(.trailing).frame(width: 46)
        } else {
            Text("\(e.hechas)/\(e.series)").foregroundStyle(Color.hueso)
        }
    }
}
