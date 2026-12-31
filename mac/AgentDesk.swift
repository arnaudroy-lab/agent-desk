// Coque Mac d'Agent Desk : une icône dans la barre des menus et la page dans un popup.
// L'app lance elle-même le desk et lit son lien à usage unique sur sa sortie :
// aucun code ni jeton n'est écrit sur disque.
import Cocoa
import ServiceManagement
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

final class Panel: NSViewController, WKNavigationDelegate, WKUIDelegate, WKScriptMessageHandler, NSWindowDelegate {
  var onCount: ((Int) -> Void)?
  var onPin: ((Bool) -> Void)?
  var onWindow: (() -> Void)?
  private let desk = Desk()
  private var web: WKWebView!
  private let status = NSTextField(labelWithString: "Démarrage…")
  private let message = NSTextField(wrappingLabelWithString: "")
  private var retry: NSButton!
  private var pin: NSButton!
  private var wantsWindow = false
  private var window: NSWindow?
  // La grille seule, puis la place du panneau de détail quand il est ouvert (460 dans style.css).
  private let gridWidth: CGFloat = 592
  private let panelWidth: CGFloat = 460
  private var grown: CGFloat = 0

  /// Le popup et la grande fenêtre partagent les mêmes règles.
  private func makeWebView() -> WKWebView {
    let configuration = WKWebViewConfiguration()
    // Rien n'est gardé sur disque : ni cache, ni stockage de la page.
    configuration.websiteDataStore = .nonPersistent()
    configuration.userContentController.add(self, name: "desk")
    // Popup fermé, la page doit continuer à recevoir les demandes.
    configuration.preferences.inactiveSchedulingPolicy = .none
    let view = WKWebView(frame: .zero, configuration: configuration)
    view.navigationDelegate = self
    view.uiDelegate = self
    return view
  }

  override func loadView() {
    web = makeWebView()

    let root = NSView(frame: NSRect(x: 0, y: 0, width: 440, height: 620))
    retry = NSButton(title: "Réessayer", target: self, action: #selector(restart))
    pin = NSButton(title: "Épingler", target: self, action: #selector(togglePin))
    pin.setButtonType(.pushOnPushOff)
    let full = NSButton(title: "Ouvrir en grand", target: self, action: #selector(openFull))
    let quit = NSButton(title: "Quitter", target: NSApp, action: #selector(NSApplication.terminate(_:)))
    status.textColor = .secondaryLabelColor
    status.setContentCompressionResistancePriority(.defaultLow, for: .horizontal)
    let bar = NSStackView(views: [status, NSView(), retry, pin, full, quit])
    bar.edgeInsets = NSEdgeInsets(top: 6, left: 10, bottom: 4, right: 10)
    message.alignment = .center
    // Le popup s'arrête sous la grille : 522 points de page (4 rangées à 440 de large), puis les boutons.
    root.setFrameSize(NSSize(width: 440, height: 522 + bar.fittingSize.height + 8))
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
    desk.stop()
    desk.start()
  }

  private func open(_ url: URL) {
    if wantsWindow {
      wantsWindow = false
      showWindow(url)
    } else {
      showStatus("●", .systemGreen, "desk actif")
      web.load(URLRequest(url: url))
    }
  }

  /// Seule la pastille prend la couleur : le texte reste discret, l'état se voit d'un coup d'œil.
  private func showStatus(_ dot: String, _ color: NSColor, _ label: String) {
    let font = status.font ?? .systemFont(ofSize: NSFont.systemFontSize)
    let text = NSMutableAttributedString(string: dot + " ", attributes: [.foregroundColor: color, .font: font])
    text.append(NSAttributedString(string: label, attributes: [.foregroundColor: NSColor.secondaryLabelColor, .font: font]))
    status.attributedStringValue = text
  }

  private func showStopped(_ text: String) {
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
      desk.askLink()
    }
  }

  private func showWindow(_ url: URL) {
    let window = NSWindow(contentRect: NSRect(x: 0, y: 0, width: gridWidth, height: 780),
      styleMask: [.titled, .closable, .miniaturizable, .resizable], backing: .buffered, defer: false)
    window.title = "Agent Desk"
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
    if let window { resize(window, drawers: 0) }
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
    // Seule la grande fenêtre change de taille, pas le popup.
    if let message = script.body as? [String: Any], let shown = message["panel"] as? Bool,
       let window, script.webView === window.contentView {
      // L'équipe des sous-agents s'ajoute à droite de la fiche.
      resize(window, drawers: shown ? ((message["team"] as? Bool) == true ? 2 : 1) : 0)
    }
  }

  private func resize(_ window: NSWindow, drawers: Int) {
    var frame = window.frame
    let screen = window.screen?.visibleFrame ?? frame
    // Largeur avant tout agrandissement : passer d'un à deux tiroirs ne doit pas l'oublier.
    let base = frame.width - grown
    if drawers > 0 {
      // Rien à ajouter si la fenêtre a déjà été agrandie à la main.
      grown = max(0, min(gridWidth + CGFloat(drawers) * panelWidth, screen.width) - base)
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
    item.button?.toolTip = "Agent Desk"
    item.button?.target = self
    item.button?.action = #selector(clicked)
    item.button?.sendAction(on: [.leftMouseUp, .rightMouseUp])
    popover.contentViewController = panel
    popover.behavior = .transient
    panel.onCount = { [weak self] count in
      self?.item.button?.image = deskIcon(alert: count > 0)
      self?.item.button?.title = count > 0 ? " \(count)" : ""
    }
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
    menu.addItem(.separator())
    let login = menu.addItem(withTitle: "Lancer à l’ouverture de session", action: #selector(toggleLogin), keyEquivalent: "")
    login.target = self
    // Relu à chaque ouverture : le réglage peut aussi changer dans Réglages Système.
    login.state = panel.loginEnabled ? .on : .off
    menu.addItem(.separator())
    menu.addItem(withTitle: "Quitter Agent Desk", action: #selector(NSApplication.terminate(_:)), keyEquivalent: "q")
    // Attaché le temps d'un clic seulement : un menu permanent prendrait aussi le clic gauche.
    item.menu = menu
    item.button?.performClick(nil)
    item.menu = nil
  }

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
  add("Agent Desk", [("Quitter Agent Desk", #selector(NSApplication.terminate(_:)), "q")])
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
