# Jogos lá de casa

Jogos web simples para os miúdos. HTML + JavaScript puro, sem passo de build,
sem publicidade e sem pedidos à internet (funciona offline depois de abrir).

## Jogos

| Jogo | Para | Pasta |
|------|------|-------|
| 🏙️🚓 Cidade 3D | João (7 anos) | [`games/cidade-3d`](games/cidade-3d/) |
| 🚓🚒 Cidade dos Heróis | João (7 anos) | [`games/cidade`](games/cidade/) |

### Cidade 3D
Uma cidade 3D com estradas, cruzamentos, semáforos, sinais STOP, peões (estilo Lego)
e trânsito que respeita os semáforos. Colisões com física (cannon-es): carros, caixotes do lixo e cones
podem ser empurrados.

- **🚓 Polícia** — perseguir o ladrão em fuga e tocar-lhe 3 vezes (ou ficar encostado) para o apanhar.
- **🚒 Bombeiros** — ir até ao fogo (caixote do lixo ou prédio inteiro) e apagar com água.
  A água aponta sozinha para o fogo mais perto quando o camião está parado perto; o botão 💧 / Espaço também lança água.

Controlos: botões no ecrã (◀ ▶ para virar, ⬆ acelerar, ⬇ travar/marcha-atrás) ou setas/WASD + Espaço.
Seta amarela e minimapa mostram para onde ir. Em tablets desliga as sombras para correr mais leve.
Bibliotecas incluídas em `games/cidade-3d/lib` (three.js r187 e cannon-es 0.20, licença MIT), sem CDN.

### Cidade dos Heróis
Uma cidade feita de peças de Lego com quatro modos:

- **🚓 Polícia** — conduzir o carro da polícia e apanhar o ladrão.
- **🚒 Bombeiros** — levar o camião até ao prédio a arder; a água sai sozinha quando está perto.
- **🏗️ Construir** — tocar num terreno 🚧, escolher casa/prédio/hospital/escola e montar peça a peça.
  Os edifícios ficam guardados na cidade (no próprio browser).
- **🚀 Espaço** — pilotar o foguetão à volta da Terra e apanhar 10 estrelas.

Controlo: tocar no ecrã (o carro vai até lá), as setas do ecrã, ou as setas/WASD do teclado.
Cada missão dá uma ⭐. As instruções também são ditas em voz alta (voz pt-PT do aparelho), para ele não precisar de ler.

## Correr localmente

Os jogos 3D usam módulos JavaScript, por isso é preciso um servidor (não basta abrir o ficheiro):

```sh
python3 -m http.server 8000
# abrir http://localhost:8000
```

## Publicar no GitHub Pages

Settings → Pages → *Deploy from a branch* → `main` / `(root)`.

## Adicionar um jogo novo

1. Criar `games/<nome>/index.html` (e os ficheiros que precisar).
2. Acrescentar um cartão em `index.html` na raiz.
