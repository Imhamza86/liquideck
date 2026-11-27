---
"@liquideck/simulator": patch
---

Protect the simulator's secret store from other local accounts. The browser
tab opened by the simulator receives private access and keeps it across
reloads. The address printed in the terminal carries no access to stored secrets.
