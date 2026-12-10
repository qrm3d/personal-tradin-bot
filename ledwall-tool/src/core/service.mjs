// Thin service used by Electron main and the CLI. Drivers are injected so tests can use the mock.
export class DeviceService {
  constructor(driver) { this.driver = driver; }
  discover() { return this.driver.discover(); }
  async open(addr) { await this.driver.connect(addr); return this.driver.snapshot(); }
  refresh() { return this.driver.snapshot(); }
  close() { return this.driver.close(); }
}
