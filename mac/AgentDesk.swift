// Coque Mac d'Agent Desk RPG : une icône dans la barre des menus et la page dans un popup.
// L'app lance elle-même le desk et lit son lien à usage unique sur sa sortie :
// aucun code ni jeton n'est écrit sur disque.
import Cocoa
import ServiceManagement
import UserNotifications
import WebKit

private let info = Bundle.main.infoDictionary ?? [:]
private let environment = ProcessInfo.processInfo.environment
private let port = Int(environment["AGENT_DESK_PORT"] ?? "") ?? 4517

/// Le processus Node du desk, lancé et arrêté avec l'app.
final class Desk {
  var onLink: ((URL) -> Void)?
  var onStop: ((String) -> Void)?
  private var process: Process?
  private var input = Pipe()
  private var output = ""
  private var errors = ""

  var isRunning: Bool { process?.isRunning ?? false }

  func start() {
    guard let node = info["DeskNode"] as? String, let root = info["DeskRoot"] as? String else {
      onStop?("App mal construite : relance mac/build.sh.")
      return
    }
    let process = Process()
    let standardOutput = Pipe()
    let standardError = Pipe()
    input = Pipe()
    output = ""
    errors = ""
    process.executableURL = URL(fileURLWithPath: node)
    process.arguments = [root + "/bin/agent-desk.js", "start"]
    var variables = environment
    // Une app lancée depuis le Finder n'a pas le PATH du terminal, où se trouve « claude ».
    variables["PATH"] = info["DeskPath"] as? String ?? variables["PATH"]
    variables["AGENT_DESK_CHILD"] = "1"
    process.environment = variables
    process.standardInput = input
    process.standardOutput = standardOutput
    process.standardError = standardError
    standardOutput.fileHandleForReading.readabilityHandler = { [weak self] handle in
      let text = String(decoding: handle.availableData, as: UTF8.self)
      DispatchQueue.main.async { self?.read(text) }
    }
    standardError.fileHandleForReading.readabilityHandler = { [weak self] handle in
      let text = String(decoding: handle.availableData, as: UTF8.self)
      DispatchQueue.main.async { self?.errors += text }
    }
    process.terminationHandler = { [weak self] ended in
      // Un court délai laisse arriver le message d'erreur avant de l'afficher.
      DispatchQueue.main.asyncAfter(deadline: .now() + 0.2) {
        guard let self, self.process === ended else { return }
        let message = self.errors.trimmingCharacters(in: .whitespacesAndNewlines)
        self.onStop?(message.isEmpty ? "Le desk s’est arrêté." : message)
      }
    }
    do {
      try process.run()
      self.process = process
    } catch {
      onStop?("Impossible de lancer le desk : \(error.localizedDescription)")
    }
  }

  /// Une ligne sur l'entrée du desk lui fait afficher un nouveau lien.
  func askLink() {
    if isRunning { try? input.fileHandleForWriting.write(contentsOf: Data("\n".utf8)) }
  }

  func stop() {
    process?.terminate()
    process = nil
  }

  private func read(_ text: String) {
    output += text
    while let end = output.firstIndex(of: "\n") {
      let line = String(output[..<end])
      output.removeSubrange(...end)
      if let start = line.range(of: "http://127.0.0.1"), let url = URL(string: String(line[start.lowerBound...])) {
        onLink?(url)
      }
    }
  }
}

/// Le premier clic agit, sans devoir d'abord activer la fenêtre.
final class FirstClickWebView: WKWebView {
  override func acceptsFirstMouse(for event: NSEvent?) -> Bool { true }
}

/// Les places proposées à un nouveau compagnon : le milieu de l'écran, puis à tour de rôle à droite et à gauche,
/// tant qu'elles tiennent à l'écran.
func companionSlots(minX: CGFloat, maxX: CGFloat) -> [CGFloat] {
  let width: CGFloat = 132, step: CGFloat = 140
  let middle = ((minX + maxX - width) / 2).rounded()
  let around = (1...12).flatMap { [middle + CGFloat($0) * step, middle - CGFloat($0) * step] }
  return [middle] + around.filter { $0 >= minX && $0 + width <= maxX }
}

/// Une fenêtre transparente, toujours devant, qui ne prend jamais le clavier : un seul personnage dedans.
private final class Companion {
  let window: NSPanel
  let web: WKWebView
  var key = ""
  var card: [String: Any] = [:]
  var ready = false

  init(configuration: WKWebViewConfiguration, navigation: WKNavigationDelegate, page: URL) {
    web = FirstClickWebView(frame: NSRect(x: 0, y: 0, width: 132, height: 140), configuration: configuration)
    web.navigationDelegate = navigation
    web.setValue(false, forKey: "drawsBackground")
    window = NSPanel(contentRect: web.frame, styleMask: [.borderless, .nonactivatingPanel], backing: .buffered, defer: false)
    window.isOpaque = false
    window.backgroundColor = .clear
    window.hasShadow = false
    window.level = .floating
    window.collectionBehavior = [.canJoinAllSpaces, .fullScreenAuxiliary]
    window.hidesOnDeactivate = false
    window.isReleasedWhenClosed = false
    window.contentView = web
    web.load(URLRequest(url: page))
  }

  func update() {
    guard ready, let data = try? JSONSerialization.data(withJSONObject: card) else { return }
    web.evaluateJavaScript("window.showCompanion?.(\(String(decoding: data, as: UTF8.self)))")
  }

  func close() {
    web.configuration.userContentController.removeScriptMessageHandler(forName: "companions")
    window.orderOut(nil)
  }
}

/// Les compagnons : une vue cachée suit le desk, puis une fenêtre par agent, que l'on place séparément.
final class Companions: NSObject, WKScriptMessageHandler {
  var onOpen: ((String) -> Void)?
  private var hub: WKWebView?
  private var page: URL?
  private weak var navigation: WKNavigationDelegate?
  private var shown: [String: Companion] = [:] // clé de l'agent → sa fenêtre
  private let placesKey = "companionPlaces"
  private let hiddenKey = "companionHiddenKeys"
  /// Tous les agents ouverts, masqués compris : la liste du menu.
  private(set) var all: [(key: String, label: String)] = []

  var hidden: [String] { UserDefaults.standard.stringArray(forKey: hiddenKey) ?? [] }

  func setHidden(_ keys: [String]) {
    UserDefaults.standard.set(keys, forKey: hiddenKey)
    sendHidden()
  }

  func toggle(_ key: String) {
    setHidden(hidden.contains(key) ? hidden.filter { $0 != key } : hidden + [key])
  }

  private func sendHidden() {
    guard let data = try? JSONSerialization.data(withJSONObject: hidden) else { return }
    hub?.evaluateJavaScript("window.hideCompanions?.(\(String(decoding: data, as: UTF8.self)))")
  }

  @objc private func hide(_ item: NSMenuItem) {
    if let key = item.representedObject as? String { toggle(key) }
  }

  func load(_ url: URL, navigation: WKNavigationDelegate) {
    close()
    self.navigation = navigation
    // Les fenêtres chargent la même page, sans le code : lui seul donne accès au desk.
    var bare = URLComponents(url: url, resolvingAgainstBaseURL: false)
    bare?.fragment = nil
    page = bare?.url
    let hub = WKWebView(frame: .zero, configuration: makeConfiguration())
    hub.navigationDelegate = navigation
    hub.load(URLRequest(url: url))
    self.hub = hub
  }

  func close() {
    hub?.configuration.userContentController.removeScriptMessageHandler(forName: "companions")
    hub = nil
    shown.values.forEach { $0.close() }
    shown = [:]
    all = []
  }

  private func makeConfiguration() -> WKWebViewConfiguration {
    let configuration = WKWebViewConfiguration()
    configuration.websiteDataStore = .nonPersistent()
    configuration.userContentController.add(self, name: "companions")
    // Des vues souvent jugées inactives : l'animation et le suivi doivent continuer.
    configuration.preferences.inactiveSchedulingPolicy = .none
    return configuration
  }

  /// Là où chacun a été posé, sinon la première place libre en bas au milieu.
  private func origin(for key: String) -> NSPoint {
    let saved = UserDefaults.standard.dictionary(forKey: placesKey) as? [String: String]
    if let text = saved?[key] {
      let point = NSPointFromString(text)
      // Un écran débranché ne doit pas l'emporter.
      if NSScreen.screens.contains(where: { $0.visibleFrame.insetBy(dx: -40, dy: -40).contains(point) }) { return point }
    }
    let screen = NSScreen.main?.visibleFrame ?? .zero
    let points = companionSlots(minX: screen.minX, maxX: screen.maxX).map { NSPoint(x: $0, y: screen.minY + 12) }
    let free = points.first { point in
      !shown.values.contains { $0.window.isVisible && $0.window.frame.intersects(NSRect(x: point.x, y: point.y, width: 132, height: 100)) }
    }
    // Tout est pris : le milieu, quitte à recouvrir un autre.
    return free ?? points[0]
  }

  private func remember(_ companion: Companion) {
    var saved = UserDefaults.standard.dictionary(forKey: placesKey) as? [String: String] ?? [:]
    saved[companion.key] = NSStringFromPoint(companion.window.frame.origin)
    UserDefaults.standard.set(saved, forKey: placesKey)
  }

  private func apply(_ cards: [[String: Any]]) {
    guard let page, let navigation else { return }
    let keys = Set(cards.compactMap { $0["key"] as? String })
    for (key, companion) in shown where !keys.contains(key) {
      companion.close()
      shown[key] = nil
    }
    for card in cards {
      guard let key = card["key"] as? String else { continue }
      let companion = shown[key] ?? Companion(configuration: makeConfiguration(), navigation: navigation, page: page)
      companion.key = key
      companion.card = card
      shown[key] = companion
      companion.update()
    }
  }

  func userContentController(_ controller: WKUserContentController, didReceive script: WKScriptMessage) {
    guard let message = script.body as? [String: Any] else { return }
    if script.webView === hub {
      if message["ready"] != nil { sendHidden() }
      if let list = message["all"] as? [[String: Any]] {
        all = list.compactMap { item in
          guard let key = item["key"] as? String, let name = item["name"] as? String else { return nil }
          let tool = ["codex": "Codex", "cursor": "Cursor"][item["tool"] as? String ?? ""] ?? "Claude"
          return (key, "\(name) · \(tool)")
        }
      }
      if let cards = message["cards"] as? [[String: Any]] { apply(cards) }
      return
    }
    guard let companion = shown.values.first(where: { $0.web === script.webView }) else { return }
    let window = companion.window
    if message["ready"] != nil {
      companion.ready = true
      companion.update()
    }
    if let size = message["size"] as? [Double], size.count == 2 {
      // Le bas ne bouge pas : la bulle pousse vers le haut.
      let corner = window.isVisible ? window.frame.origin : origin(for: companion.key)
      window.setFrame(NSRect(x: corner.x, y: corner.y, width: size[0], height: size[1]), display: true)
      window.orderFrontRegardless()
    }
    if let move = message["move"] as? [Double], move.count == 2 {
      // La page compte vers le bas, l'écran du Mac vers le haut.
      window.setFrameOrigin(NSPoint(x: window.frame.minX + move[0], y: window.frame.minY - move[1]))
      remember(companion)
    }
    if let id = message["open"] as? String { onOpen?(id) }
    if message["menu"] != nil {
      let menu = NSMenu()
      let item = menu.addItem(withTitle: "Masquer ce compagnon", action: #selector(hide(_:)), keyEquivalent: "")
      item.target = self
      item.representedObject = companion.key
      menu.popUp(positioning: nil, at: NSEvent.mouseLocation, in: nil)
    }
  }
}

/// L'alerte : une notification et un petit air 8 bits, chacun désactivable depuis le menu.
final class Alerts: NSObject, UNUserNotificationCenterDelegate {
  var onOpen: ((String) -> Void)?
  private let silentKey = "alertSoundOff"
  private let mutedKey = "alertsOff"
  private let chime = NSSound(data: Alerts.tune())

  var enabled: Bool {
    get { !UserDefaults.standard.bool(forKey: mutedKey) }
    set { UserDefaults.standard.set(!newValue, forKey: mutedKey) }
  }
  var soundEnabled: Bool {
    get { !UserDefaults.standard.bool(forKey: silentKey) }
    set {
      UserDefaults.standard.set(!newValue, forKey: silentKey)
      // Réactivé : on entend tout de suite à quoi il ressemble.
      if newValue { chime?.play() }
    }
  }

  override init() {
    super.init()
    UNUserNotificationCenter.current().delegate = self
  }

  func send(id: String, title: String, text: String) {
    if soundEnabled { chime?.stop(); chime?.play() }
    guard enabled else { return }
    let center = UNUserNotificationCenter.current()
    // Demandée à la première alerte seulement, au moment où l'on comprend pourquoi.
    center.requestAuthorization(options: [.alert]) { granted, _ in
      guard granted else { return }
      let content = UNMutableNotificationContent()
      content.title = title
      content.body = text
      content.userInfo = ["agent": id]
      // Un seul avis par agent : le nouveau remplace l'ancien.
      center.add(UNNotificationRequest(identifier: id, content: content, trigger: nil))
    }
  }

  // Sans ceci, rien ne s'affiche quand l'app est au premier plan.
  func userNotificationCenter(_ center: UNUserNotificationCenter, willPresent notification: UNNotification,
    withCompletionHandler done: @escaping (UNNotificationPresentationOptions) -> Void) {
    done([.banner])
  }

  func userNotificationCenter(_ center: UNUserNotificationCenter, didReceive response: UNNotificationResponse,
    withCompletionHandler done: @escaping () -> Void) {
    let id = response.notification.request.content.userInfo["agent"] as? String
    DispatchQueue.main.async { if let id { self.onOpen?(id) } }
    done()
  }

  /// Quatre notes carrées qui montent, fabriquées ici : pas de fichier son à embarquer.
  private static func tune() -> Data {
    let rate = 22050
    var samples: [Int16] = []
    for (pitch, length) in [(523.25, 0.08), (659.25, 0.08), (783.99, 0.08), (1046.5, 0.22)] {
      let count = Int(Double(rate) * length)
      for index in 0..<count {
        let high = (Double(index) * pitch / Double(rate)).truncatingRemainder(dividingBy: 1) < 0.5
        let fade = 1 - Double(index) / Double(count)
        samples.append(Int16((high ? 1 : -1) * 5000 * fade))
      }
    }
    var data = Data()
    func text(_ value: String) { data.append(contentsOf: Array(value.utf8)) }
    func number<T: FixedWidthInteger>(_ value: T) { withUnsafeBytes(of: value.littleEndian) { data.append(contentsOf: $0) } }
    text("RIFF"); number(UInt32(36 + samples.count * 2)); text("WAVEfmt ")
    number(UInt32(16)); number(UInt16(1)); number(UInt16(1))
    number(UInt32(rate)); number(UInt32(rate * 2)); number(UInt16(2)); number(UInt16(16))
    text("data"); number(UInt32(samples.count * 2))
    samples.forEach { number($0) }
    return data
  }
}

final class Panel: NSViewController, WKNavigationDelegate, WKUIDelegate, WKScriptMessageHandler, NSWindowDelegate {
  var onCount: ((Int) -> Void)?
  var onPin: ((Bool) -> Void)?
  var onWindow: (() -> Void)?
  var onShow: (() -> Void)?
  private let desk = Desk()
  private var web: WKWebView!
  private let status = NSTextField(labelWithString: "Démarrage…")
  private let message = NSTextField(wrappingLabelWithString: "")
  private var retry: NSButton!
  private var pin: NSButton!
  private var wantsWindow = false
  private var wantsCompanions = false
  // Une seule demande de lien à la fois : deux lignes envoyées d'affilée n'en donneraient qu'un.
  private var asking = false
  let companions = Companions()
  let alerts = Alerts()
  private var window: NSWindow?
  // La grille seule, puis la place du panneau de détail quand il est ouvert (460 dans style.css).
  private let gridWidth: CGFloat = 592
  private let panelWidth: CGFloat = 460
  private var grown: CGFloat = 0
  private var barHeight: CGFloat = 0
  // Le popup sur la grille, et la rangée de boutons que la taverne ajoute sous la salle.
  private let popupHeight: CGFloat = 522
  private let tavernButtons: CGFloat = 54

  /// Affichés tant qu'on ne les a pas masqués depuis le menu du clic droit.
  var companionsEnabled: Bool { !UserDefaults.standard.bool(forKey: "companionsHidden") }

  func setCompanions(_ enabled: Bool) {
    UserDefaults.standard.set(!enabled, forKey: "companionsHidden")
    wantsCompanions = enabled && desk.isRunning
    if wantsCompanions { requestLink() } else { companions.close() }
  }

  private func requestLink() {
    if asking { return }
    asking = true
    desk.askLink()
  }

  private func openCompanion(_ id: String) {
    let big = window?.contentView as? WKWebView
    if let window {
      NSApp.activate(ignoringOtherApps: true)
      window.makeKeyAndOrderFront(nil)
    } else {
      onShow?()
    }
    guard let data = try? JSONSerialization.data(withJSONObject: [id]) else { return }
    (big ?? web).evaluateJavaScript("window.deskOpen?.(\(String(decoding: data, as: UTF8.self))[0])")
  }

  /// Le popup et la grande fenêtre partagent les mêmes règles.
  private func makeWebView() -> WKWebView {
    let configuration = WKWebViewConfiguration()
    // Rien n'est gardé sur disque : ni cache, ni stockage de la page.
    configuration.websiteDataStore = .nonPersistent()
    configuration.userContentController.add(self, name: "desk")
    keepSound(configuration.userContentController)
    // Popup fermé, la page doit continuer à recevoir les demandes.
    configuration.preferences.inactiveSchedulingPolicy = .none
    let view = WKWebView(frame: .zero, configuration: configuration)
    view.navigationDelegate = self
    view.uiDelegate = self
    return view
  }

  /// La page n'a pas de stockage durable : les réglages du son sont gardés ici et rendus à chaque chargement.
  private func keepSound(_ controller: WKUserContentController) {
    controller.removeAllUserScripts()
    guard let prefs = soundLiteral() else { return }
    controller.addUserScript(WKUserScript(source: "window.deskSound = \(prefs);", injectionTime: .atDocumentStart, forMainFrameOnly: true))
  }

  /// Écrit en littéral JavaScript : la valeur vient de la page, elle n'est jamais recopiée telle quelle.
  private func soundLiteral() -> String? {
    guard let prefs = UserDefaults.standard.string(forKey: "soundPrefs"),
      let data = try? JSONSerialization.data(withJSONObject: [prefs]) else { return nil }
    return "\(String(decoding: data, as: UTF8.self))[0]"
  }

  private func saveSound(_ prefs: String, from sender: WKWebView?) {
    UserDefaults.standard.set(prefs, forKey: "soundPrefs")
    guard let literal = soundLiteral() else { return }
    for view in [web, window?.contentView as? WKWebView].compactMap({ $0 }) {
      keepSound(view.configuration.userContentController)
      // L'autre fenêtre, déjà ouverte, suit aussitôt.
      if view !== sender { view.evaluateJavaScript("window.deskSoundSet?.(\(literal))") }
    }
  }

  override func loadView() {
    web = makeWebView()

    let root = NSView(frame: NSRect(x: 0, y: 0, width: 440, height: 620))
    retry = NSButton(title: "Réessayer", target: self, action: #selector(restart))
    pin = NSButton(title: "Épingler", target: self, action: #selector(togglePin))
    pin.setButtonType(.pushOnPushOff)
    let full = NSButton(title: "Ouvrir en grand", target: self, action: #selector(openFull))
    let quit = NSButton(title: "Quitter", target: NSApp, action: #selector(NSApplication.terminate(_:)))
    status.textColor = .labelColor
    status.setContentCompressionResistancePriority(.defaultLow, for: .horizontal)
    let bar = NSStackView(views: [status, NSView(), retry, pin, full, quit])
    bar.edgeInsets = NSEdgeInsets(top: 6, left: 10, bottom: 4, right: 10)
    message.alignment = .center
    // Le popup s'arrête sous la grille : popupHeight points de page (4 rangées à 440 de large), puis les boutons.
    root.setFrameSize(NSSize(width: 440, height: popupHeight + bar.fittingSize.height + 8))
    barHeight = bar.fittingSize.height + 8
    for view in [web!, bar, message] {
      view.translatesAutoresizingMaskIntoConstraints = false
      root.addSubview(view)
    }
    NSLayoutConstraint.activate([
      web.topAnchor.constraint(equalTo: root.topAnchor),
      web.leadingAnchor.constraint(equalTo: root.leadingAnchor),
      web.trailingAnchor.constraint(equalTo: root.trailingAnchor),
      web.bottomAnchor.constraint(equalTo: bar.topAnchor),
      bar.leadingAnchor.constraint(equalTo: root.leadingAnchor),
      bar.trailingAnchor.constraint(equalTo: root.trailingAnchor),
      // La marge sous les boutons, que la pile n'ajoute pas elle-même en bas du popup.
      bar.bottomAnchor.constraint(equalTo: root.bottomAnchor, constant: -8),
      message.centerYAnchor.constraint(equalTo: web.centerYAnchor),
      message.leadingAnchor.constraint(equalTo: root.leadingAnchor, constant: 24),
      message.trailingAnchor.constraint(equalTo: root.trailingAnchor, constant: -24),
    ])
    view = root
    preferredContentSize = root.frame.size

    companions.onOpen = { [weak self] id in self?.openCompanion(id) }
    alerts.onOpen = { [weak self] id in self?.openCompanion(id) }
    desk.onLink = { [weak self] url in self?.open(url) }
    desk.onStop = { [weak self] text in self?.showStopped(text) }
    restart()
  }

  @objc func restart() {
    retry.isHidden = true
    message.isHidden = true
    web.isHidden = false
    status.stringValue = "Démarrage…"
    // Un nouveau desk a un nouveau jeton : l'ancienne fenêtre ne pourrait plus agir.
    window?.close()
    wantsWindow = false
    wantsCompanions = false
    asking = false
    companions.close()
    desk.stop()
    desk.start()
  }

  private func open(_ url: URL) {
    asking = false
    if wantsWindow {
      wantsWindow = false
      showWindow(url)
    } else if wantsCompanions {
      wantsCompanions = false
      var page = URLComponents(url: url, resolvingAgainstBaseURL: false)
      page?.path = "/companions.html"
      if let address = page?.url { companions.load(address, navigation: self) }
    } else {
      showStatus("●", .systemGreen, "desk actif")
      web.load(URLRequest(url: url))
      wantsCompanions = companionsEnabled
    }
    // Chaque page a son lien : on les demande l'un après l'autre.
    if wantsWindow || wantsCompanions { requestLink() }
  }

  /// Seule la pastille prend la couleur. Le texte garde la couleur normale : en gris, il disparaît sur le fond translucide du popup.
  private func showStatus(_ dot: String, _ color: NSColor, _ label: String) {
    let font = status.font ?? .systemFont(ofSize: NSFont.systemFontSize)
    let text = NSMutableAttributedString(string: dot + " ", attributes: [.foregroundColor: color, .font: font])
    text.append(NSAttributedString(string: label, attributes: [.foregroundColor: NSColor.labelColor, .font: font]))
    status.attributedStringValue = text
  }

  private func showStopped(_ text: String) {
    companions.close()
    showStatus("○", .systemRed, "desk arrêté")
    message.stringValue = text.contains("déjà pris")
      ? "Un desk tourne déjà dans un terminal.\nArrête-le (Ctrl+C), puis clique sur Réessayer."
      : text
    message.isHidden = false
    web.isHidden = true
    retry.isHidden = false
    onCount?(0)
  }

  @objc func openFull() {
    if let window {
      onWindow?()
      NSApp.activate(ignoringOtherApps: true)
      window.makeKeyAndOrderFront(nil)
    } else if desk.isRunning {
      // Chaque page a son lien à usage unique : on en demande un nouveau au desk.
      wantsWindow = true
      requestLink()
    }
  }

  private func showWindow(_ url: URL) {
    let window = NSWindow(contentRect: NSRect(x: 0, y: 0, width: gridWidth, height: 780),
      styleMask: [.titled, .closable, .miniaturizable, .resizable], backing: .buffered, defer: false)
    window.title = "Agent Desk RPG"
    window.isReleasedWhenClosed = false
    window.delegate = self
    window.contentView = makeWebView()
    window.center()
    window.setFrameAutosaveName("grid")
    // Quitter l'app avec un tiroir ouvert mémorise la fenêtre élargie : sans fiche, ce surplus reste noir.
    if window.frame.width > gridWidth {
      var frame = window.frame
      frame.size.width = gridWidth
      window.setFrame(frame, display: false)
    }
    grown = 0
    (window.contentView as? WKWebView)?.load(URLRequest(url: url))
    self.window = window
    onWindow?()
    // Fenêtre ouverte, l'app se comporte comme les autres : Dock et Cmd+Tab.
    NSApp.setActivationPolicy(.regular)
    NSApp.activate(ignoringOtherApps: true)
    window.makeKeyAndOrderFront(nil)
  }

  func windowWillClose(_ notification: Notification) {
    // Fermée avec une fiche ouverte : la largeur mémorisée doit rester celle de la grille.
    if let window { resize(window, forPanel: false) }
    (window?.contentView as? WKWebView)?.configuration.userContentController.removeScriptMessageHandler(forName: "desk")
    window?.contentView = nil
    window = nil
    NSApp.setActivationPolicy(.accessory)
  }

  /// Lu et changé depuis le menu du clic droit ; désactivé tant que l'utilisateur ne l'active pas.
  var loginEnabled: Bool { SMAppService.mainApp.status == .enabled }


  func setLogin(_ enabled: Bool) {
    do {
      if enabled {
        try SMAppService.mainApp.register()
        // macOS peut exiger une validation dans ses réglages.
        if SMAppService.mainApp.status == .requiresApproval { SMAppService.openSystemSettingsLoginItems() }
      } else {
        try SMAppService.mainApp.unregister()
      }
    } catch {
      let alert = NSAlert()
      alert.messageText = "Impossible de changer le lancement automatique : \(error.localizedDescription)"
      alert.runModal()
    }
  }

  @objc private func togglePin() { onPin?(pin.state == .on) }

  var isPinned: Bool { pin.state == .on }

  /// Le même réglage que le bouton « Épingler » du popup, depuis le menu du clic droit.
  func setPinned(_ pinned: Bool) {
    pin.state = pinned ? .on : .off
    togglePin()
  }

  func shutDown() { desk.stop() }

  func userContentController(_ controller: WKUserContentController, didReceive script: WKScriptMessage) {
    if let count = script.body as? Int { onCount?(count) }
    if let message = script.body as? [String: Any], let prefs = message["sound"] as? String, prefs.count < 200 {
      saveSound(prefs, from: script.webView)
    }
    // Le popup et la grande fenêtre voient les mêmes demandes : seul le popup, toujours chargé, alerte.
    if let message = script.body as? [String: Any], let alert = message["alert"] as? [String: String],
       script.webView === web, let id = alert["id"], let title = alert["title"] {
      alerts.send(id: id, title: title, text: alert["text"] ?? "")
    }
    // Le popup ne change de hauteur que pour la taverne ; la grande fenêtre a déjà la place.
    if let message = script.body as? [String: Any], let tavern = message["tavern"] as? Bool, script.webView === web {
      preferredContentSize = NSSize(width: 440, height: popupHeight + (tavern ? tavernButtons : 0) + barHeight)
    }
    // Seule la grande fenêtre change de largeur, pas le popup.
    if let message = script.body as? [String: Any], let shown = message["panel"] as? Bool,
       let window, script.webView === window.contentView {
      resize(window, forPanel: shown)
    }
  }

  private func resize(_ window: NSWindow, forPanel shown: Bool) {
    var frame = window.frame
    let screen = window.screen?.visibleFrame ?? frame
    // Largeur avant tout agrandissement : deux annonces d'ouverture de suite ne doivent pas l'oublier.
    let base = frame.width - grown
    if shown {
      // Rien à ajouter si la fenêtre a déjà été agrandie à la main.
      grown = max(0, min(gridWidth + panelWidth, screen.width) - base)
      frame.size.width = base + grown
      // Près du bord droit, la fenêtre recule pour que le panneau reste à l'écran.
      frame.origin.x = max(screen.minX, min(frame.origin.x, screen.maxX - frame.width))
    } else {
      frame.size.width = base
      grown = 0
    }
    window.setFrame(frame, display: true, animate: true)
  }

  // La vue ne quitte jamais le desk local.
  func webView(_ webView: WKWebView, decidePolicyFor action: WKNavigationAction, decisionHandler: @escaping @MainActor @Sendable (WKNavigationActionPolicy) -> Void) {
    let url = action.request.url
    let local = url?.host == "127.0.0.1" && (port == 0 || url?.port == port)
    decisionHandler(local ? .allow : .cancel)
  }

  // Sans ceci, la confirmation de l'arrêt forcé ne s'afficherait jamais.
  func webView(_ webView: WKWebView, runJavaScriptConfirmPanelWithMessage text: String, initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping @MainActor @Sendable (Bool) -> Void) {
    let alert = NSAlert()
    alert.messageText = text
    alert.addButton(withTitle: "Couper")
    alert.addButton(withTitle: "Annuler")
    completionHandler(alert.runModal() == .alertFirstButtonReturn)
  }
}

/// La tête du personnage, en couleurs. Quand un agent a besoin de toi, elle est posée sur un disque orange,
/// la couleur des demandes dans la page.
private func deskIcon(alert: Bool = false) -> NSImage {
  let head = Bundle.main.url(forResource: "head", withExtension: "png").flatMap { NSImage(contentsOf: $0) }
  let size = NSSize(width: 19, height: 19)
  let image = NSImage(size: size, flipped: false) { bounds in
    if alert {
      NSColor(srgbRed: 0.949, green: 0.569, blue: 0.169, alpha: 1).setFill()
      NSBezierPath(ovalIn: bounds).fill()
    }
    head?.draw(in: alert ? bounds.insetBy(dx: 1.5, dy: 1.5) : bounds)
    return true
  }
  // Une image « modèle » serait repeinte d'une seule couleur par macOS.
  image.isTemplate = false
  return image
}

final class App: NSObject, NSApplicationDelegate {
  private var item: NSStatusItem!
  private let popover = NSPopover()
  private let panel = Panel()

  func applicationDidFinishLaunching(_ notification: Notification) {
    item = NSStatusBar.system.statusItem(withLength: NSStatusItem.variableLength)
    item.button?.image = deskIcon()
    item.button?.imagePosition = .imageLeading
    item.button?.toolTip = "Agent Desk RPG"
    item.button?.target = self
    item.button?.action = #selector(clicked)
    item.button?.sendAction(on: [.leftMouseUp, .rightMouseUp])
    popover.contentViewController = panel
    popover.behavior = .transient
    panel.onCount = { [weak self] count in
      self?.item.button?.image = deskIcon(alert: count > 0)
      self?.item.button?.title = count > 0 ? " \(count)" : ""
    }
    panel.onShow = { [weak self] in self?.showDesk() }
    panel.onWindow = { [weak self] in self?.popover.performClose(nil) }
    panel.onPin = { [weak self] pinned in self?.popover.behavior = pinned ? .applicationDefined : .transient }
    // Le desk démarre tout de suite, sans attendre le premier clic.
    _ = panel.view
  }

  /// Clic gauche : le popup. Clic droit (ou Ctrl+clic) : le menu.
  @objc private func clicked() {
    let event = NSApp.currentEvent
    if event?.type == .rightMouseUp || event?.modifierFlags.contains(.control) == true {
      showMenu()
    } else {
      toggle()
    }
  }

  private func showMenu() {
    popover.performClose(nil)
    let menu = NSMenu()
    func add(_ title: String, _ action: Selector, key: String = "", checked: Bool = false) {
      let entry = menu.addItem(withTitle: title, action: action, keyEquivalent: key)
      entry.target = self
      entry.state = checked ? .on : .off
    }
    add("Afficher le desk", #selector(showDesk))
    add("Garder le desk au premier plan", #selector(toggleKeepOnTop), checked: panel.isPinned)
    add("Ouvrir en grand", #selector(openFull))
    addCompanionsMenu(to: menu)
    add("Notifier quand un agent a besoin de moi", #selector(toggleAlerts), checked: panel.alerts.enabled)
    add("Jouer un son", #selector(toggleSound), checked: panel.alerts.soundEnabled)
    menu.addItem(.separator())
    let login = menu.addItem(withTitle: "Lancer à l’ouverture de session", action: #selector(toggleLogin), keyEquivalent: "")
    login.target = self
    // Relu à chaque ouverture : le réglage peut aussi changer dans Réglages Système.
    login.state = panel.loginEnabled ? .on : .off
    menu.addItem(.separator())
    menu.addItem(withTitle: "Quitter Agent Desk RPG", action: #selector(NSApplication.terminate(_:)), keyEquivalent: "q")
    // Attaché le temps d'un clic seulement : un menu permanent prendrait aussi le clic gauche.
    item.menu = menu
    item.button?.performClick(nil)
    item.menu = nil
  }

  @objc private func toggleAlerts() { panel.alerts.enabled.toggle() }

  @objc private func toggleSound() { panel.alerts.soundEnabled.toggle() }

  @objc private func toggleLogin() {
    panel.setLogin(!panel.loginEnabled)
  }

  private func toggle() {
    if popover.isShown {
      popover.performClose(nil)
    } else {
      showDesk()
    }
  }

  @objc private func showDesk() {
    guard let button = item.button else { return }
    if !popover.isShown { popover.show(relativeTo: button.bounds, of: button, preferredEdge: .minY) }
    NSApp.activate(ignoringOtherApps: true)
    popover.contentViewController?.view.window?.makeKey()
  }

  @objc private func toggleKeepOnTop() {
    panel.setPinned(!panel.isPinned)
    // Épingler un popup fermé ne montrerait rien : on l'affiche.
    if panel.isPinned { showDesk() }
  }

  @objc private func openFull() { panel.openFull() }

  /// Tout masquer, ou choisir un par un.
  private func addCompanionsMenu(to menu: NSMenu) {
    let submenu = NSMenu()
    func add(_ title: String, _ action: Selector, checked: Bool = false) -> NSMenuItem {
      let entry = submenu.addItem(withTitle: title, action: action, keyEquivalent: "")
      entry.target = self
      entry.state = checked ? .on : .off
      return entry
    }
    _ = add("Afficher les compagnons", #selector(toggleCompanions), checked: panel.companionsEnabled)
    let hidden = panel.companions.hidden
    if panel.companionsEnabled && !panel.companions.all.isEmpty {
      submenu.addItem(.separator())
      for agent in panel.companions.all {
        add(agent.label, #selector(toggleCompanion(_:)), checked: !hidden.contains(agent.key)).representedObject = agent.key
      }
    }
    // Un masqué dont la session est fermée n'est plus dans la liste : ceci le retrouve.
    if !hidden.isEmpty {
      submenu.addItem(.separator())
      _ = add("Tout réafficher", #selector(showAllCompanions))
    }
    menu.addItem(withTitle: "Compagnons sur le bureau", action: nil, keyEquivalent: "").submenu = submenu
  }

  @objc private func toggleCompanions() { panel.setCompanions(!panel.companionsEnabled) }

  @objc private func toggleCompanion(_ item: NSMenuItem) {
    if let key = item.representedObject as? String { panel.companions.toggle(key) }
  }

  @objc private func showAllCompanions() { panel.companions.setHidden([]) }

  func applicationWillTerminate(_ notification: Notification) { panel.shutDown() }
}

/// Sans ces menus, Cmd+C, Cmd+V, Cmd+W et Cmd+Q ne marchent pas.
private func mainMenu() -> NSMenu {
  let main = NSMenu()
  func add(_ title: String, _ items: [(String, Selector, String)]) {
    let menu = NSMenu(title: title)
    for (label, action, key) in items { menu.addItem(withTitle: label, action: action, keyEquivalent: key) }
    let holder = NSMenuItem()
    holder.submenu = menu
    main.addItem(holder)
  }
  add("Agent Desk RPG", [("Quitter Agent Desk RPG", #selector(NSApplication.terminate(_:)), "q")])
  add("Édition", [
    ("Couper", #selector(NSText.cut(_:)), "x"), ("Copier", #selector(NSText.copy(_:)), "c"),
    ("Coller", #selector(NSText.paste(_:)), "v"), ("Tout sélectionner", #selector(NSText.selectAll(_:)), "a"),
  ])
  add("Fenêtre", [("Fermer", #selector(NSWindow.performClose(_:)), "w"), ("Réduire", #selector(NSWindow.performMiniaturize(_:)), "m")])
  return main
}

let application = NSApplication.shared
let delegate = App()
application.delegate = delegate
application.mainMenu = mainMenu()
application.setActivationPolicy(.accessory)
application.run()
