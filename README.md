# Jogos lá de casa

Jogos web simples para os miúdos. HTML + JavaScript puro, sem passo de build,
sem publicidade e sem pedidos à internet (funciona offline depois de abrir).
A exceção é o Xadrez em dois aparelhos, que precisa de internet para os ligar (ver abaixo).

## Jogos

| Jogo | Para | Pasta |
|------|------|-------|
| 🏙️🚓 Cidade 3D | João (7 anos) | [`games/cidade-3d`](games/cidade-3d/) |
| 🚓🚒 Cidade dos Heróis | João (7 anos) | [`games/cidade`](games/cidade/) |
| ♞♛ Xadrez | Pai contra João | [`games/xadrez`](games/xadrez/) |

### Cidade 3D
Uma cidade 3D com estradas às curvas, uma rotunda, cruzamentos em T, de 4 e de 5 vias, semáforos,
sinais STOP, peões (estilo Lego) e trânsito que respeita os semáforos e dá a volta à rotunda.
Céu com nuvens a andar, colinas ao longe e prédios com telhados de telha. Colisões com física (cannon-es):
carros, caixotes do lixo e cones podem ser empurrados; os carros nunca atravessam os prédios.

- **🚓 Polícia** — perseguir o ladrão em fuga e tocar-lhe 3 vezes (ou ficar encostado) para o apanhar.
- **🚒 Bombeiros** — ir até ao fogo (caixote do lixo ou prédio inteiro) e apagar com água.
  A água aponta sozinha para o fogo mais perto quando o camião está parado perto; o botão 💧 / Espaço também lança água.
- **🚶 A pé** — o botão 🚶 (ou tecla E) tira o herói do carro: andar, saltar, apanhar moedas 🪙
  (10 moedas = 1 estrela), subir às peças de Lego gigantes do parque, dar pontapés nos cones,
  cumprimentar os peões, apitar (polícia) ou usar a mangueira (bombeiro). 🚓/🚒 ou E para voltar ao carro.

Controlos: botões no ecrã (◀ ▶ virar, ⬆ acelerar, ⬇ travar/marcha-atrás; a pé, círculo para andar e ⤴️ para saltar)
ou setas/WASD + Espaço (sirene/água no carro, saltar a pé), F (apito/água a pé) e E (sair/entrar).
Seta amarela e minimapa mostram para onde ir. Em tablets usa sombras e texturas mais leves.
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

### Xadrez
Xadrez para dois jogadores, cada um no seu aparelho (tablet ou PC), ou os dois no mesmo aparelho.

- **🏁 Começar um jogo** — escolher brancas, pretas ou à sorte. Aparece um código de 4 números e um QR.
- **🔢 Entrar com código** — no outro aparelho, escrever o código num teclado grande, ou ler o QR com a câmara
  (o QR abre o link `games/xadrez/?sala=1234`).
- **👨‍👦 Os dois neste aparelho** — jogo no mesmo ecrã, sem internet.

Ao tocar numa peça aparecem as casas para onde pode ir. O jogo mostra de quem é a vez, assinala a última jogada,
avisa o xeque e explica o xeque-mate e os empates. Um peão que chega ao fim pode escolher em que peça se transforma.
**Voltar atrás** só desfaz a jogada se o outro jogador deixar. **Jogar outra vez** troca as cores.
Se a ligação cair, o jogo volta a ligar sozinho. Quem criou o jogo pode retomá-lo em **Continuar jogo**.

Ligação: [PeerJS](https://peerjs.com/) (WebRTC). O servidor público gratuito do PeerJS (`0.peerjs.com`) só serve
para os dois aparelhos se encontrarem pelo código. Depois as jogadas vão diretamente de um aparelho para o outro.
Não precisa de conta nem de chaves.
Bibliotecas incluídas em `games/xadrez/lib` (PeerJS 1.5.5, chess.js 0.10.3 e qrcode-generator; licenças em `LICENSES.txt`), sem CDN.

## Correr localmente

Os jogos 3D usam módulos JavaScript, por isso é preciso um servidor (não basta abrir o ficheiro):

```sh
python3 -m http.server 8000
# abrir http://localhost:8000
```

## Publicar no GitHub Pages

Settings → Pages → *Deploy from a branch* → `main` / `(root)`.

## Adicionar um jogo novo

1. Criar `games/<nome>/index.html` (e os ficheiros que precisar) e `games/<nome>/version.js`.
2. Acrescentar um cartão em `index.html` na raiz (com `data-game="<nome>"`) e o `<script>` do `version.js`.
3. Acrescentar o jogo à tabela e uma secção neste README.
