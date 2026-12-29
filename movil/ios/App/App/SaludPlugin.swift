// Apple Salud: lee el peso y guarda los entrenos. Nada más.
import Capacitor
import HealthKit

@objc(SaludPlugin)
class SaludPlugin: CAPPlugin, CAPBridgedPlugin {
    let identifier = "SaludPlugin"
    let jsName = "Salud"
    let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "pedir", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "peso", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "entreno", returnType: CAPPluginReturnPromise),
    ]
    private let salud = HKHealthStore()
    private let masa = HKQuantityType(.bodyMass)

    /// iOS enseña su propia ventana la primera vez. Para leer no dice si se ha
    /// aceptado: si no, simplemente no llegan pesos.
    @objc func pedir(_ call: CAPPluginCall) {
        guard HKHealthStore.isHealthDataAvailable() else { call.reject("Este iPhone no tiene Salud"); return }
        Task {
            do {
                try await salud.requestAuthorization(toShare: [HKObjectType.workoutType()], read: [masa])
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
                let dia = DateFormatter()
                dia.calendar = Calendar(identifier: .gregorian)
                dia.locale = Locale(identifier: "en_US_POSIX")
                dia.dateFormat = "yyyy-MM-dd"
                var porDia: [String: Double] = [:]
                for m in try await consulta.result(for: salud) {
                    porDia[dia.string(from: m.endDate)] = m.quantity.doubleValue(for: .gramUnit(with: .kilo))
                }
                call.resolve(["pesos": porDia.map { ["date": $0.key, "kg": $0.value] as [String: Any] }])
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
