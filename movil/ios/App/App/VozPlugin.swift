// Dictado para el chat del Coach: escucha y va mandando el texto a la web.
// Usa el reconocimiento de voz del iPhone; si el español está en el móvil, el
// audio no sale de él. No se guarda ninguna grabación.
import AVFoundation
import Capacitor
import Speech
import UIKit

/// El audio llega por su propio hilo, y la petición cambia desde el principal.
private final class Entrada: @unchecked Sendable {
    private let candado = NSLock()
    private var peticion: SFSpeechAudioBufferRecognitionRequest?
    func poner(_ p: SFSpeechAudioBufferRecognitionRequest?) { candado.lock(); peticion = p; candado.unlock() }
    func meter(_ b: AVAudioPCMBuffer) { candado.lock(); peticion?.append(b); candado.unlock() }

    /// Volumen de 0 a 1, para la onda
    static func nivel(_ b: AVAudioPCMBuffer) -> Double {
        guard let m = b.floatChannelData?[0], b.frameLength > 0 else { return 0 }
        var suma: Float = 0
        for i in 0..<Int(b.frameLength) { suma += m[i] * m[i] }
        let db = 20 * log10(max(1e-6, (suma / Float(b.frameLength)).squareRoot()))
        return Double(min(1, max(0, (db + 50) / 40)))
    }
}

@objc(VozPlugin)
class VozPlugin: CAPPlugin, CAPBridgedPlugin {
    let identifier = "VozPlugin"
    let jsName = "Voz"
    let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "estado", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "empezar", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "parar", returnType: CAPPluginReturnPromise),
    ]
    // Todo lo de abajo se toca solo desde el hilo principal
    private let reconocedor = SFSpeechRecognizer(locale: Locale(identifier: "es-ES"))
    private let entrada = Entrada()
    private var motor: AVAudioEngine?
    private var peticion: SFSpeechAudioBufferRecognitionRequest?
    private var tarea: SFSpeechRecognitionTask?
    private var palabras: [String] = []
    private var turno = 0            // lo que conteste una petición vieja no cuenta
    private var desde = Date()
    private var fallos = 0
    private var parando: CAPPluginCall?

    override func load() {
        let centro = NotificationCenter.default
        // Una llamada, Siri o irse a otra app: se acaba y se queda lo dicho
        for n in [AVAudioSession.interruptionNotification, UIApplication.didEnterBackgroundNotification] {
            centro.addObserver(forName: n, object: nil, queue: .main) { [weak self] _ in self?.cortar() }
        }
        // Cascos que se ponen o se quitan: iOS para el micrófono y hay que rehacerlo
        centro.addObserver(forName: .AVAudioEngineConfigurationChange, object: nil, queue: .main) { [weak self] n in
            guard let self, let motor = self.motor, n.object as? AVAudioEngine === motor, self.parando == nil, !motor.isRunning else { return }
            motor.inputNode.removeTap(onBus: 0)
            do { try self.escuchar(motor) } catch { self.cortar() }
        }
    }

    @objc func estado(_ call: CAPPluginCall) {
        call.resolve([
            "disponible": reconocedor?.isAvailable ?? false,
            "enMovil": reconocedor?.supportsOnDeviceRecognition ?? false,
        ])
    }

    @objc func empezar(_ call: CAPPluginCall) {
        SFSpeechRecognizer.requestAuthorization { voz in
            guard voz == .authorized else { call.reject("Sin permiso para reconocer la voz", "PERMISO"); return }
            AVAudioSession.sharedInstance().requestRecordPermission { micro in
                guard micro else { call.reject("Sin permiso para el micrófono", "PERMISO"); return }
                DispatchQueue.main.async { self.arrancar(call) }
            }
        }
    }

    private func arrancar(_ call: CAPPluginCall) {
        guard motor == nil else { call.reject("Ya está escuchando"); return }
        guard let reconocedor, reconocedor.isAvailable else { call.reject("El reconocimiento de voz no está disponible ahora"); return }
        palabras = Array((call.getArray("palabras") as? [String] ?? []).prefix(100))
        let nuevo = AVAudioEngine()
        do {
            let sesion = AVAudioSession.sharedInstance()
            try sesion.setCategory(.record, mode: .default)
            try sesion.setAllowHapticsAndSystemSoundsDuringRecording(true)
            try sesion.setActive(true)
            motor = nuevo
            fallos = 0
            pedir()
            try escuchar(nuevo)
            call.resolve()
        } catch {
            acabar()
            call.reject(error.localizedDescription)
        }
    }

    private func escuchar(_ motor: AVAudioEngine) throws {
        let formato = motor.inputNode.outputFormat(forBus: 0)
        // Sin micrófono el formato viene a cero, y engancharse a él cierra la app
        guard formato.sampleRate > 0, formato.channelCount > 0 else {
            throw NSError(domain: "Voz", code: 1, userInfo: [NSLocalizedDescriptionKey: "No hay micrófono"])
        }
        let entrada = self.entrada
        motor.inputNode.installTap(onBus: 0, bufferSize: 2048, format: formato) { [weak self] trozo, _ in
            entrada.meter(trozo)
            let nivel = Entrada.nivel(trozo)
            DispatchQueue.main.async { self?.notifyListeners("nivel", data: ["nivel": nivel]) }
        }
        motor.prepare()
        try motor.start()
    }

    private func pedir() {
        guard let reconocedor else { return }
        let p = SFSpeechAudioBufferRecognitionRequest()
        p.shouldReportPartialResults = true
        p.addsPunctuation = true
        p.taskHint = .dictation
        p.contextualStrings = palabras
        p.requiresOnDeviceRecognition = reconocedor.supportsOnDeviceRecognition
        turno += 1
        let mio = turno
        desde = Date()
        peticion = p
        entrada.poner(p)
        tarea = reconocedor.recognitionTask(with: p) { [weak self] r, error in
            let texto = r?.bestTranscription.formattedString
            let cierre = r?.speechRecognitionMetadata != nil || r?.isFinal == true
            let fin = r?.isFinal == true || error != nil
            DispatchQueue.main.async { self?.llega(mio, texto, cierre, fin, error != nil) }
        }
    }

    private func llega(_ mio: Int, _ texto: String?, _ cierre: Bool, _ fin: Bool, _ mal: Bool) {
        guard mio == turno, motor != nil else { return }
        // `cierre`: esa frase ya no cambia. Lo siguiente puede empezar de cero.
        if texto != nil || fin {
            var datos: [String: Any] = ["cierre": cierre || fin]
            if let texto { datos["texto"] = texto }
            notifyListeners("texto", data: datos)
        }
        guard fin else { return }
        if parando != nil { acabar(); return }
        // iOS da por acabada la petición (un silencio largo, el minuto de tope):
        // se abre otra y se sigue escuchando. Si falla nada más abrirla, se deja.
        fallos = mal && Date().timeIntervalSince(desde) < 1 ? fallos + 1 : 0
        if fallos >= 3 { cortar() } else { pedir() }
    }

    @objc func parar(_ call: CAPPluginCall) {
        let descartar = call.getBool("descartar") ?? false
        DispatchQueue.main.async {
            guard let motor = self.motor, self.parando == nil else { call.resolve(); return }
            self.parando = call
            if descartar { self.acabar(); return }
            motor.inputNode.removeTap(onBus: 0)
            motor.stop()
            self.entrada.poner(nil)
            self.peticion?.endAudio()
            // El texto definitivo tarda un poco; si no llega, vale lo que haya
            let mio = self.turno
            DispatchQueue.main.asyncAfter(deadline: .now() + 2) { if mio == self.turno { self.acabar() } }
        }
    }

    private func cortar() {
        guard motor != nil, parando == nil else { return }
        acabar()
        notifyListeners("fin", data: [:])
    }

    private func acabar() {
        turno += 1
        entrada.poner(nil)
        tarea?.cancel()
        tarea = nil
        peticion = nil
        if let motor { motor.inputNode.removeTap(onBus: 0); motor.stop() }
        motor = nil
        // Devuelve el sonido a lo que estuviera puesto (la música sigue sola)
        let sesion = AVAudioSession.sharedInstance()
        try? sesion.setActive(false, options: .notifyOthersOnDeactivation)
        try? sesion.setCategory(.soloAmbient)
        parando?.resolve()
        parando = nil
    }
}
