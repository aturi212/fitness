// Manda la carrera de hoy a la app Entreno del Apple Watch, con sus pasos.
import Capacitor
import HealthKit
import WorkoutKit

@objc(RelojPlugin)
class RelojPlugin: CAPPlugin, CAPBridgedPlugin {
    let identifier = "RelojPlugin"
    let jsName = "Reloj"
    let pluginMethods: [CAPPluginMethod] = [CAPPluginMethod(name: "enviar", returnType: CAPPluginReturnPromise)]

    /// Cada paso trae metros («m») o segundos («s»); sin nada, hasta que se pulse
    @available(iOS 17.0, *)
    private static func meta(_ d: JSObject?) -> WorkoutGoal {
        func num(_ k: String) -> Double? { (d?[k] as? NSNumber)?.doubleValue }
        if let m = num("m"), m > 0 { return .distance(m, .meters) }
        if let s = num("s"), s > 0 { return .time(s, .seconds) }
        return .open
    }

    @objc func enviar(_ call: CAPPluginCall) {
        guard #available(iOS 17.0, *), WorkoutScheduler.isSupported else { call.reject("no-soportado"); return }
        let bloques: [IntervalBlock] = (call.getArray("bloques") ?? []).compactMap { $0 as? JSObject }.map { b in
            var correr = IntervalStep(.work)
            correr.step.goal = Self.meta(b["correr"] as? JSObject)
            var bloque = IntervalBlock()
            bloque.steps = [correr]
            if let pausa = b["pausa"] as? JSObject {
                var suave = IntervalStep(.recovery)
                suave.step.goal = Self.meta(pausa)
                bloque.steps.append(suave)
            }
            bloque.iterations = max(1, (b["veces"] as? NSNumber)?.intValue ?? 1)
            return bloque
        }
        guard !bloques.isEmpty else { call.reject("Falta la carrera"); return }
        let plan = WorkoutPlan(.custom(CustomWorkout(
            activity: .running, location: call.getBool("dentro") == true ? .indoor : .outdoor,
            displayName: call.getString("nombre") ?? "ONIX",
            warmup: call.getObject("calentar").map { WorkoutStep(goal: Self.meta($0)) },
            blocks: bloques,
            cooldown: call.getObject("soltar").map { WorkoutStep(goal: Self.meta($0)) })))
        Task {
            let reloj = WorkoutScheduler.shared
            var permiso = await reloj.authorizationState
            if permiso != .authorized { permiso = await reloj.requestAuthorization() }
            guard permiso == .authorized else { call.reject("sin-permiso"); return }
            // Solo se manda la de hoy: la que hubiera antes se cambia por esta
            await reloj.removeAllWorkouts()
            let cuando = Calendar.current.dateComponents([.year, .month, .day, .hour, .minute], from: Date().addingTimeInterval(60))
            await reloj.schedule(plan, at: cuando)
            call.resolve(["enviado": await !reloj.scheduledWorkouts.isEmpty])
        }
    }
}
