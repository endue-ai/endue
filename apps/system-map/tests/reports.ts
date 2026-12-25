// Reports of computers that do not exist, as the macOS tools print them. Their addresses are the ones
// reserved for documentation.

const json = (type: string, ...records: object[]) => JSON.stringify({ [type]: records });

/** One process of lsof's socket report. */
export function socketsOf(pid: number, name: string, ...remotes: string[]) {
  const records = remotes.map((remote, i) => {
    const [local, to] = remote.split(" ");
    return `f${i + 20}\nPTCP\nn${local}:${50000 + pid + i}->${to}\nTST=ESTABLISHED\n`;
  });
  return `p${pid}\nc${name}\n${records.join("")}`;
}

/** A notebook on Wi-Fi, with a USB drive in use and Bluetooth headphones. */
export const notebook = {
  hardware: json("SPHardwareDataType", {
    machine_name: "MacBook Pro",
    machine_model: "Mac16,1",
    chip_type: "Apple M4",
    number_processors: "proc 10:4:6:0",
    physical_memory: "16 GB",
  }),
  battery:
    "Now drawing from 'Battery Power'\n -InternalBattery-0 (id=1)\t72%; discharging; 3:30 remaining present: true",
  thermal: "Note: No thermal warning level has been recorded\n",
  batterySensors: '    "BatteryInstalled" = Yes\n    "Voltage" = 12100\n    "CycleCount" = 48\n',
  physicalSensors:
    '+-o CPU die  <class IOHWSensor, id 0x91, active>\n    "current-value" = 41\n    "type" = "temperature"\n',
  usb: [
    "+-o Root  <class IORegistryEntry, id 0x1, active>",
    "  +-o AppleT8132USBXHCI@01000000  <class AppleT8132USBXHCI, id 0x2, active>",
    "    +-o Portable SSD@01100000  <class IOUSBHostDevice, id 0x3, active>",
  ].join("\n"),
  interfaces: [
    "lo0: flags=8049<UP,LOOPBACK,RUNNING,MULTICAST> mtu 16384",
    "\tinet 127.0.0.1 netmask 0xff000000",
    "en0: flags=8863<UP,BROADCAST,RUNNING> mtu 1500",
    "\tether 00:00:5e:00:53:01",
    "\tinet 192.0.2.5 netmask 0xffffff00 broadcast 192.0.2.255",
  ].join("\n"),
  services: json("SPNetworkDataType", {
    _name: "Wi-Fi",
    interface: "en0",
    type: "AirPort",
    spnetwork_service_order: 0,
    IPv4: { Addresses: ["192.0.2.5"], Router: "192.0.2.1" },
  }),
  storage: json(
    "SPStorageDataType",
    {
      _name: "Macintosh HD",
      mount_point: "/",
      size_in_bytes: 512e9,
      volume_uuid: "system",
      physical_drive: { device_name: "Internal disk", is_internal_disk: "yes", protocol: "PCIe" },
    },
    {
      _name: "Field notes",
      mount_point: "/Volumes/Field notes",
      size_in_bytes: 1e12,
      volume_uuid: "field-notes",
      physical_drive: { device_name: "Portable SSD", is_internal_disk: "no", protocol: "USB" },
    },
  ),
  audio: json("SPAudioDataType", {
    _name: "Devices",
    _items: [
      {
        _name: "MacBook Pro Speakers",
        coreaudio_device_transport: "coreaudio_device_type_builtin",
      },
      {
        _name: "Headphones",
        coreaudio_default_audio_output_device: "spaudio_yes",
        coreaudio_device_transport: "coreaudio_device_type_bluetooth",
      },
    ],
  }),
  bluetooth: json("SPBluetoothDataType", {
    controller_properties: { controller_chipset: "BCM_4388", controller_state: "attrib_on" },
    device_connected: [{ Headphones: { device_minorType: "Headphones" } }],
  }),
  wifi: json("SPAirPortDataType", {
    spairport_airport_interfaces: [
      {
        _name: "en0",
        spairport_status_information: "spairport_status_connected",
        spairport_current_network_information: { _name: "Studio", spairport_network_channel: "44" },
      },
    ],
  }),
  vpn: "",
  peers: "? (192.0.2.1) at 00:00:5e:00:53:02 on en0 ifscope [ethernet]",
  neighbors6: "",
  processes: [
    " 410  1.2  204800 /System/Applications/Safari.app/Contents/MacOS/Safari",
    " 320  0.3  102400 /System/Library/CoreServices/Finder.app/Contents/MacOS/Finder",
    " 512  0.1   51200 /System/Applications/Utilities/Terminal.app/Contents/MacOS/Terminal",
    "  88  0.0    2048 /usr/sbin/idled",
  ].join("\n"),
  sockets: socketsOf(410, "Safari", "192.0.2.5 203.0.113.10:443"),
  files: { "field-notes": "p320\ncFinder\nfcwd\nar\ntDIR\nf12\nar\ntREG\n" },
};

const apps = ["Mail", "Music", "Notes", "Photos", "Build Monitor Dashboard"];

/** A desktop computer with more of everything than the map has room for, and nothing on USB in use. */
export const desktop = {
  ...notebook,
  hardware: json("SPHardwareDataType", {
    machine_name: "Mac Studio",
    chip_type: "Apple M4 Max",
    number_processors: "proc 16:12:4:0",
    physical_memory: "128 GB",
  }),
  battery: "Now drawing from 'AC Power'\n",
  batterySensors: '    "BatteryInstalled" = No\n    "Voltage" = 0\n',
  physicalSensors: "",
  usb: [
    "+-o Root  <class IORegistryEntry, id 0x1, active>",
    "  +-o AppleT6041USBXHCI@00000000  <class AppleT6041USBXHCI, id 0x2, active>",
    "    +-o USB2.1 Hub@00100000  <class IOUSBHostDevice, id 0x3, active>",
    "      +-o Keyboard@00110000  <class IOUSBHostDevice, id 0x4, active>",
    "      +-o Camera@00120000  <class IOUSBHostDevice, id 0x5, active>",
    "  +-o AppleT6041USBXHCI@01000000  <class AppleT6041USBXHCI, id 0x6, active>",
  ].join("\n"),
  interfaces: [
    "en0: flags=8863<UP,BROADCAST,RUNNING> mtu 1500",
    "\tinet 192.0.2.5 netmask 0xffffff00 broadcast 192.0.2.255",
    "en1: flags=8863<UP,BROADCAST,RUNNING> mtu 1500",
    "\tinet 198.51.100.5 netmask 0xffffff00 broadcast 198.51.100.255",
    "utun4: flags=8051<UP,POINTOPOINT> mtu 1280",
    "\tinet 233.252.0.5 --> 233.252.0.5 netmask 0xffffffff",
  ].join("\n"),
  services: json(
    "SPNetworkDataType",
    {
      _name: "Ethernet",
      interface: "en0",
      type: "Ethernet",
      spnetwork_service_order: 0,
      IPv4: { Addresses: ["192.0.2.5"], Router: "192.0.2.1" },
    },
    {
      _name: "Wi-Fi",
      interface: "en1",
      type: "AirPort",
      spnetwork_service_order: 1,
      IPv4: { Addresses: ["198.51.100.5"], Router: "198.51.100.1" },
    },
  ),
  audio: json("SPAudioDataType", { _name: "Devices", _items: [] }),
  bluetooth: json("SPBluetoothDataType", {
    controller_properties: { controller_chipset: "BCM_4388" },
    device_connected: [{ "Desk Mouse": { device_minorType: "Mouse" } }],
  }),
  processes: [
    notebook.processes,
    ...apps.map((app, i) => ` ${600 + i} 0.1 1024 /Applications/${app}.app/Contents/MacOS/${app}`),
    ` 900  0.2    4096 /usr/bin/ssh`,
  ].join("\n"),
  sockets: [
    socketsOf(410, "Safari", "192.0.2.5 203.0.113.10:443", "192.0.2.5 203.0.113.11:80"),
    ...apps.map((app, i) => socketsOf(600 + i, app, `192.0.2.5 203.0.113.${20 + i}:443`)),
    socketsOf(900, "ssh", "192.0.2.5 192.0.2.40:22", "233.252.0.5 203.0.113.60:22"),
  ].join(""),
  files: { "field-notes": "" },
};

/** The same with a wired and a wireless interface in use, and one program that uses both. */
export const busy = {
  ...desktop,
  interfaces: desktop.interfaces.split("\nutun4")[0],
  sockets: [
    socketsOf(410, "Safari", "192.0.2.5 203.0.113.10:443", "192.0.2.5 203.0.113.11:80"),
    ...apps.map((app, i) => socketsOf(600 + i, app, `192.0.2.5 203.0.113.${20 + i}:443`)),
    socketsOf(900, "ssh", "192.0.2.5 192.0.2.40:22", "198.51.100.5 198.51.100.40:22"),
  ].join(""),
};
