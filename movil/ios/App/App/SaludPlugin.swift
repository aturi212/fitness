// Apple Salud: lee lo que miden el Apple Watch y el iPhone, y guarda los entrenos.
import Capacitor
import CoreLocation
import HealthKit

@objc(SaludPlugin)
class SaludPlugin: CAPPlugin, CAPBridgedPlugin {
    let identifier = "SaludPlugin"
    let jsName = "Salud"
    let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "pedir", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "peso", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "dias", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "entreno", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "salidas", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "salida", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "vigilar", returnType: CAPPluginReturnPromise),
    ]
    private let salud = HKHealthStore()
    private let masa = HKQuantityType(.bodyMass)
    private let sueno = HKCategoryType(.sleepAnalysis)
    /// Último valor conocido de cada una, con el nombre que usa index.html
    private let ultimos: [(String, HKQuantityTypeIdentifier, HKUnit)] = [
        ("peso", .bodyMass, .gramUnit(with: .kilo)),
        ("grasa", .bodyFatPercentage, .percent()),
        ("reposo", .restingHeartRate, .count().unitDivided(by: .minute())),
        ("vfc", .heartRateVariabilitySDNN, .secondUnit(with: .milli)),
        ("vo2", .vo2Max, HKUnit(from: "ml/kg*min")),
    ]
    private static func fechas() -> DateFormatter {
        let f = DateFormatter()
        f.calendar = Calendar(identifier: .gregorian)
        f.locale = Locale(identifier: "en_US_POSIX")
        f.dateFormat = "yyyy-MM-dd"
        return f
    }

    /// iOS enseña su propia ventana la primera vez. Para leer no dice si se ha
    /// aceptado: si no, simplemente no llegan datos.
    @objc func pedir(_ call: CAPPluginCall) {
        guard HKHealthStore.isHealthDataAvailable() else { call.reject("Este iPhone no tiene Salud"); return }
        var leer: Set<HKObjectType> = [sueno, HKObjectType.workoutType(), HKSeriesType.workoutRoute()]
        for id in [.stepCount, .activeEnergyBurned, .appleExerciseTime, .heartRate, .distanceWalkingRunning] + ultimos.map({ $0.1 }) { leer.insert(HKQuantityType(id)) }
        Task {
            do {
                try await salud.requestAuthorization(toShare: [HKObjectType.workoutType()], read: leer)
                call.resolve(["entrenos": salud.authorizationStatus(for: .workoutType()) == .sharingAuthorized])
            } catch { call.reject(error.localizedDescription) }
        }
    }

    /// El último peso de cada día, desde hace `dias`.
    @objc func peso(_ call: CAPPluginCall) {
        let desde = Calendar.current.date(byAdding: .day, value: -(call.getInt("dias") ?? 90), to: Date())
        let consulta = HKSampleQueryDescriptor(
            predicates: [.quantitySample(type: masa, predicate: HKQuery.predicateForSamples(withStart: desde, end: nil))],
            sortDescriptors: [SortDescriptor(\.endDate)])
        Task {
            do {
                let dia = Self.fechas()
                var porDia: [String: Double] = [:]
                for m in try await consulta.result(for: salud) {
                    porDia[dia.string(from: m.endDate)] = m.quantity.doubleValue(for: .gramUnit(with: .kilo))
                }
                call.resolve(["pesos": porDia.map { ["date": $0.key, "kg": $0.value] as [String: Any] }])
            } catch { call.reject(error.localizedDescription) }
        }
    }

    /// Lo que suma cada día. Salud ya descuenta lo que cuentan a la vez el reloj y el iPhone.
    private func suma(_ id: HKQuantityTypeIdentifier, _ unidad: HKUnit, desde: Date) async throws -> [(Date, Double)] {
        let consulta = HKStatisticsCollectionQueryDescriptor(
            predicate: .quantitySample(type: HKQuantityType(id), predicate: HKQuery.predicateForSamples(withStart: desde, end: nil)),
            options: .cumulativeSum, anchorDate: desde, intervalComponents: DateComponents(day: 1))
        return try await consulta.result(for: salud).statistics().compactMap { e in
            e.sumQuantity().map { (e.startDate, $0.doubleValue(for: unidad)) }
        }
    }

    /// Pasos por día, tramos de sueño y el último valor de lo demás.
    @objc func dias(_ call: CAPPluginCall) {
        let cal = Calendar.current
        let hoy = cal.startOfDay(for: Date())
        let desde = cal.date(byAdding: .day, value: -(call.getInt("dias") ?? 45), to: hoy) ?? hoy
        Task {
            do {
                let dia = Self.fechas()
                let pasos = try await suma(.stepCount, .count(), desde: desde)
                let noches = try await HKSampleQueryDescriptor(
                    predicates: [.categorySample(type: sueno, predicate: HKQuery.predicateForSamples(withStart: desde, end: nil))],
                    sortDescriptors: [SortDescriptor(\.startDate)]).result(for: salud)
                var reloj = noches.contains { $0.sourceRevision.productType?.hasPrefix("Watch") == true }
                let tramos: [[String: Any]] = noches.compactMap { m in
                    guard let v = HKCategoryValueSleepAnalysis(rawValue: m.value) else { return nil }
                    let t = HKCategoryValueSleepAnalysis.allAsleepValues.contains(v) ? "d" : v == .awake ? "a" : "c"
                    return ["i": m.startDate.timeIntervalSince1970 * 1000, "f": m.endDate.timeIntervalSince1970 * 1000, "t": t]
                }
                var resumen: [String: Any] = [:]
                if let v = try await suma(.activeEnergyBurned, .kilocalorie(), desde: hoy).last { resumen["energia"] = v.1 }
                if let v = try await suma(.appleExerciseTime, .minute(), desde: hoy).last { resumen["ejercicio"] = v.1 }
                for (nombre, id, unidad) in ultimos {
                    let m = try await HKSampleQueryDescriptor(
                        predicates: [.quantitySample(type: HKQuantityType(id))],
                        sortDescriptors: [SortDescriptor(\.endDate, order: .reverse)], limit: 1).result(for: salud).first
                    guard let m else { continue }
                    resumen[nombre] = m.quantity.doubleValue(for: unidad)
                    if m.sourceRevision.productType?.hasPrefix("Watch") == true { reloj = true }
                }
                call.resolve([
                    "pasos": pasos.map { ["date": dia.string(from: $0.0), "n": $0.1] as [String: Any] },
                    "tramos": tramos, "resumen": resumen, "reloj": reloj,
                ])
            } catch { call.reject(error.localizedDescription) }
        }
    }

    // ---- Correr y andar: lo que graba el reloj ----
    private static let distancia = HKQuantityType(.distanceWalkingRunning)
    private static let latidos = HKUnit.count().unitDivided(by: .minute())

    /// Carreras y caminatas desde hace `dias`, sin las que guardó ONIX.
    @objc func salidas(_ call: CAPPluginCall) {
        let desde = Calendar.current.date(byAdding: .day, value: -(call.getInt("dias") ?? 60), to: Date())
        let fechas = HKQuery.predicateForSamples(withStart: desde, end: nil)
        let tipos = NSCompoundPredicate(orPredicateWithSubpredicates: [
            HKQuery.predicateForWorkouts(with: .running), HKQuery.predicateForWorkouts(with: .walking)])
        Task {
            do {
                let entrenos = try await HKSampleQueryDescriptor(
                    predicates: [.workout(NSCompoundPredicate(andPredicateWithSubpredicates: [fechas, tipos]))],
                    sortDescriptors: [SortDescriptor(\.startDate)]).result(for: salud)
                let rutas = try await HKSampleQueryDescriptor(
                    predicates: [.workoutRoute(fechas)], sortDescriptors: [SortDescriptor(\.startDate)]).result(for: salud)
                let lista: [[String: Any]] = entrenos.compactMap { w in
                    let fuente = w.sourceRevision.source
                    if fuente.bundleIdentifier.hasPrefix("io.github.aturi212.fitness") { return nil }
                    let metros = w.statistics(for: Self.distancia)?.sumQuantity()?.doubleValue(for: .meter())
                        ?? w.totalDistance?.doubleValue(for: .meter())
                    var s: [String: Any] = [
                        "id": w.uuid.uuidString.lowercased(),
                        "tipo": w.workoutActivityType == .running ? "correr" : "andar",
                        "dentro": w.metadata?[HKMetadataKeyIndoorWorkout] as? Bool ?? false,
                        "inicio": w.startDate.timeIntervalSince1970 * 1000, "fin": w.endDate.timeIntervalSince1970 * 1000,
                        "seg": w.duration.rounded(), "m": (metros ?? 0).rounded(),
                        "ruta": rutas.contains { $0.sourceRevision.source == fuente && $0.startDate < w.endDate && $0.endDate > w.startDate },
                        "fuente": w.sourceRevision.productType?.hasPrefix("Watch") == true ? "Apple Watch" : fuente.name,
                    ]
                    if let v = w.statistics(for: HKQuantityType(.heartRate))?.averageQuantity() { s["pulso"] = v.doubleValue(for: Self.latidos).rounded() }
                    if let v = w.statistics(for: HKQuantityType(.activeEnergyBurned))?.sumQuantity() { s["kcal"] = v.doubleValue(for: .kilocalorie()).rounded() }
                    return s
                }
                call.resolve(["salidas": lista])
            } catch { call.reject(error.localizedDescription) }
        }
    }

    /// Avisa («cambio») cuando el reloj pasa un entreno o su recorrido con ONIX abierta.
    private var vigilando = false
    @objc func vigilar(_ call: CAPPluginCall) {
        call.resolve()
        DispatchQueue.main.async {
            guard !self.vigilando else { return }
            self.vigilando = true
            for tipo in [HKObjectType.workoutType(), HKSeriesType.workoutRoute()] as [HKSampleType] {
                var primera = true // la consulta contesta una vez al arrancar, sin que haya nada nuevo
                self.salud.execute(HKObserverQuery(sampleType: tipo, predicate: nil) { [weak self] _, listo, error in
                    if primera { primera = false } else if error == nil { self?.notifyListeners("cambio", data: [:]) }
                    listo()
                })
            }
        }
    }

    /// Segundos en marcha desde que empezó, sin contar las pausas
    private static func reloj(_ w: HKWorkout) -> (Date) -> Double {
        var pausas: [(Date, Date)] = []
        var abierta: Date?
        for e in w.workoutEvents ?? [] {
            switch e.type {
            case .pause, .motionPaused: if abierta == nil { abierta = e.dateInterval.start }
            case .resume, .motionResumed: if let a = abierta { pausas.append((a, e.dateInterval.start)); abierta = nil }
            default: break
            }
        }
        if let a = abierta { pausas.append((a, w.endDate)) }
        return { d in
            let parado = pausas.reduce(0.0) { $0 + max(0, min(d, $1.1).timeIntervalSince($1.0)) }
            return max(0, d.timeIntervalSince(w.startDate) - parado)
        }
    }
    private static func entresacar<T>(_ v: [T], _ n: Int) -> [T] {
        guard v.count > n else { return v }
        return (0..<n).map { v[$0 * (v.count - 1) / (n - 1)] }
    }

    /// El detalle de una: recorrido, pulso y metros acumulados, cada uno con su segundo.
    /// Se lee al abrirla y no se guarda en ningún sitio.
    @objc func salida(_ call: CAPPluginCall) {
        guard let id = call.getString("id").flatMap(UUID.init(uuidString:)) else { call.reject("Falta el id"); return }
        Task {
            do {
                guard let w = try await HKSampleQueryDescriptor(
                    predicates: [.workout(HKQuery.predicateForObject(with: id))], sortDescriptors: [], limit: 1).result(for: salud).first
                else { call.reject("Ya no está en Salud"); return }
                let seg = Self.reloj(w), suyo = HKQuery.predicateForObjects(from: w)

                var puntos: [[Double]] = []
                for r in try await HKSampleQueryDescriptor(
                    predicates: [.workoutRoute(suyo)], sortDescriptors: [SortDescriptor(\.startDate)]).result(for: salud) {
                    for try await p in HKWorkoutRouteQueryDescriptor(r).results(for: salud) where p.horizontalAccuracy >= 0 && p.horizontalAccuracy < 50 {
                        puntos.append([p.coordinate.latitude, p.coordinate.longitude, seg(p.timestamp).rounded()])
                    }
                }
                // Dentro del entreno el reloj junta las muestras: esto las vuelve a separar
                var pulso: [[Double]] = []
                for try await e in HKQuantitySeriesSampleQueryDescriptor(
                    predicate: .quantitySample(type: HKQuantityType(.heartRate), predicate: suyo), options: .orderByQuantitySampleStartDate).results(for: salud) {
                    pulso.append([seg(e.dateInterval.start).rounded(), e.quantity.doubleValue(for: Self.latidos).rounded()])
                }
                var metros: [[Double]] = [], suma = 0.0
                for try await e in HKQuantitySeriesSampleQueryDescriptor(
                    predicate: .quantitySample(type: Self.distancia, predicate: suyo), options: .orderByQuantitySampleStartDate).results(for: salud) {
                    suma += e.quantity.doubleValue(for: .meter())
                    metros.append([(seg(e.dateInterval.end) * 10).rounded() / 10, (suma * 10).rounded() / 10])
                }
                call.resolve(["recorrido": Self.entresacar(puntos, 700), "pulso": Self.entresacar(pulso, 180), "metros": Self.entresacar(metros, 3000)])
            } catch { call.reject(error.localizedDescription) }
        }
    }

    @objc func entreno(_ call: CAPPluginCall) {
        guard salud.authorizationStatus(for: .workoutType()) == .sharingAuthorized,
              let id = call.getString("id"), let inicio = call.getDouble("inicio"), let fin = call.getDouble("fin"), fin > inicio
        else { call.resolve(["guardado": false]); return }
        let c = HKWorkoutConfiguration()
        c.activityType = call.getString("tipo") == "correr" ? .running : .traditionalStrengthTraining
        let b = HKWorkoutBuilder(healthStore: salud, configuration: c, device: .local())
        Task {
            do {
                try await b.beginCollection(at: Date(timeIntervalSince1970: inicio / 1000))
                // Con el mismo identificador, Salud sustituye en vez de duplicar
                try await b.addMetadata([HKMetadataKeySyncIdentifier: id, HKMetadataKeySyncVersion: 1])
                try await b.endCollection(at: Date(timeIntervalSince1970: fin / 1000))
                _ = try await b.finishWorkout()
                call.resolve(["guardado": true])
            } catch { call.reject(error.localizedDescription) }
        }
    }
}
