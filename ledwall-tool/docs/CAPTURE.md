# Capturing NovaLCT <-> VX Pro traffic (Wireshark)

Goal: settle which ports and frames your VX Pro really uses (sources disagree: TCP 5200 vs 15200, UDP 3800 discovery).
This only listens. It changes nothing on the processor.

1. On the PC that runs NovaLCT, install Wireshark. Connect the PC and the processor to the same switch/subnet.
2. Install the dissector: copy `wireshark/novastar.lua` from https://github.com/sarakusha/novastar into Wireshark's personal plugins folder (Help > About > Folders > Personal Lua Plugins).
3. Start capture on the Ethernet adapter. Capture filter: `host <processor-ip> or udp port 3800`.
4. In NovaLCT, do only these, pausing ~5 s between each, and note the order and wall-clock time:
   a. Open NovaLCT and connect (discovery + connect).
   b. Read-only views: open the screen/brightness page. Do NOT click Send/Save.
   c. Optional, only if the wall can tolerate it: change brightness by 1 step and back.
5. Stop and save as `vxpro-readonly.pcapng`. Share with Wireshark's "Decode As > novastar" applied on the ports you see.
6. Before sharing, check the capture for anything private (device names, IPs, passwords).
7. Quick port check without Wireshark: `netstat -ano | findstr <processor-ip>` (Windows) on the PC while NovaLCT is connected; the local/remote port shown is what we need.
