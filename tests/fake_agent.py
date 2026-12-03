"""Faux harnais pour les tests : appelle le modèle via le proxy de mesure, puis écrit son livrable dans un fichier
(comme un agent de code) au lieu de l'afficher. Il laisse aussi un lien symbolique, qui ne doit jamais être lu."""
import json
import os
import sys
import urllib.request

base = os.environ["OPENAI_BASE_URL"]
req = urllib.request.Request(base + "/chat/completions", method="POST", headers={"Content-Type": "application/json"},
                             data=json.dumps({"model": "good-model", "stream": True,
                                              "messages": [{"role": "user", "content": sys.argv[1]}]}).encode())
urllib.request.urlopen(req, timeout=10).read()

page = """<!DOCTYPE html><html><head><meta name="viewport" content="width=device-width">
<style>body{color:#1F3F6E;background:#4A86C5} @media (max-width:600px){body{margin:0}}</style></head>
<body><header>DoctoAnimo</header><p>2,90 € par réservation. RGPD, HDS.</p><section>FAQ</section>
<footer>pied</footer><script>console.log(1)</script></body></html>"""
with open("index.html", "w", encoding="utf-8") as f:
    f.write(page)
try:
    os.symlink("/etc/hostname", "lien-hors-dossier")
except OSError:  # Windows sans mode développeur : pas le droit de créer un lien symbolique
    pass
if os.environ.get("FAKE_AGENT_SILENT"):
    # Comme Qwen + OpenCode (24/11) : livrable écrit dans un fichier, aucun texte final dans la sortie JSON.
    print('{"type":"step_start","part":{"type":"step-start"}}')
else:
    print("J'ai créé index.html.")
