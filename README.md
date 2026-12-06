<p align="center"><img src="docs/logo.png" alt="ReqLab" width="180"></p>

# ReqLab

Cliente de API para desktop Windows, feito com Tauri 2, React, TypeScript e Tailwind v4.
Usa tema dark com destaques verdes em contornos e bordas.

![ReqLab](docs/screenshot.png)

## Stack

- **Tauri 2** (Rust + WebView2): janela sem moldura, com barra de título própria
- **React 19 + TypeScript + Vite**
- **Tailwind CSS v4**: os tokens de tema ficam em `src/index.css` (`@theme`)
- **Zustand**: estado e persistência local (`src/store.ts`)
- **CodeMirror 6**: editor e visualizador de JSON (`src/components/CodeView.tsx`)
- **Lucide** para os ícones. As fontes **Geist** (interface) e **Geist Mono** (usada em todo texto monospace) vêm embutidas, então funcionam offline
- As requisições HTTP saem pelo Rust via **reqwest** (`src-tauri/src/lib.rs`), sem CORS
- **i18n** próprio (`src/i18n.ts`): inglês (padrão), português e espanhol

## Publicar uma nova versão

O workflow `.github/workflows/release.yml` roda quando uma tag `v*` chega ao GitHub. Ele compila os
instaladores, assina os pacotes de atualização e cria uma release em **rascunho** com tudo anexado:

| Sistema | Arquivos |
| --- | --- |
| Windows | `.msi` e `-setup.exe` |
| Linux (x64) | `.deb` (Debian/Ubuntu/Mint), `.rpm` (Fedora/RHEL/openSUSE) e `.AppImage` (qualquer distro) |
| macOS | `.dmg` universal (Apple Silicon e Intel) |
| Atualização automática | `latest.json` e um `.sig` para cada pacote |

Os pacotes Linux são gerados no Ubuntu 22.04, para rodarem também em distribuições um pouco mais antigas.
O app do macOS tem só assinatura ad-hoc (não é notarizado): na primeira abertura é preciso liberar em
**Ajustes do Sistema → Privacidade e Segurança → Abrir Mesmo Assim**.

### Onde fica a versão

Só no **`package.json`**. O `src-tauri/tauri.conf.json` aponta para ele (`"version": "../package.json"`) e
`scripts/sync-version.mjs` copia o número para `src-tauri/Cargo.toml` e `src-tauri/Cargo.lock`.
Não edite a versão à mão nesses arquivos: use o `npm version` (passo 2), que faz tudo de uma vez.

### Antes da primeira release (uma vez só)

1. Cadastre a chave privada do updater como secret do repositório (**Settings → Secrets and variables →
   Actions**), ou pelo terminal:

```bash
gh secret set TAURI_SIGNING_PRIVATE_KEY < ~/.tauri/reqlab-updater.key
```

2. Se a chave tiver senha, cadastre também `TAURI_SIGNING_PRIVATE_KEY_PASSWORD`.
3. Guarde um backup da chave privada fora do computador (veja [Atualização automática](#atualização-automática)).

### Passo a passo

**1. Atualize a `main` e confira o CI.** Tudo o que vai na versão já precisa estar mesclado, com o CI verde:

```bash
git checkout main
```

```bash
git pull
```

```bash
gh run list --branch main --limit 3
```

**2. Suba a versão.** O `npm version` atualiza `package.json`, `package-lock.json`, `Cargo.toml` e
`Cargo.lock`, faz o commit `Release vX.Y.Z` e cria a tag `vX.Y.Z`. Use um número exato:

```bash
npm version 0.5.0 -m "Release v%s"
```

ou deixe o npm calcular a partir da versão atual (`patch` = 0.4.0 → 0.4.1, `minor` → 0.5.0, `major` → 1.0.0):

```bash
npm version minor -m "Release v%s"
```

**3. Envie o commit e a tag.** É o push da tag que dispara o workflow:

```bash
git push --follow-tags
```

**4. Acompanhe o build** (uns 15 a 25 minutos; Windows, Linux e macOS rodam em paralelo) na aba
**Actions** ou pelo terminal:

```bash
gh run watch
```

**5. Revise o rascunho** em **Releases**: confira se estão todos os arquivos da tabela acima, escreva as
notas da versão (o que mudou) e, se possível, instale e abra o app em pelo menos um sistema.

**6. Publique** clicando em **Publish release**, ou:

```bash
gh release edit v0.5.0 --draft=false --latest
```

**7. Confira a atualização automática.** O endpoint que os apps instalados consultam deve responder com
a versão nova:

```bash
curl -sL https://github.com/eduardo239/reqlab3/releases/latest/download/latest.json
```

Em até 6 horas (ou ao abrir o app) quem está numa versão anterior recebe o aviso na barra de status.

### Se algo der errado

- **O workflow falhou logo no início:** a tag não bate com a versão do `package.json`, a versão está
  diferente no `Cargo.toml`/`Cargo.lock`, ou falta o secret da chave do updater. A mensagem de erro diz qual.
- **Um dos builds falhou** (ex.: só o macOS): corrija se for preciso e rode de novo só os jobs que falharam.
  O workflow reaproveita o rascunho existente em vez de criar outro:

```bash
gh run rerun --failed
```

- **A tag foi criada no commit errado (ainda sem publicar):** apague a tag local e a remota, corrija e crie de novo:

```bash
git tag -d v0.5.0
```

```bash
git push origin :refs/tags/v0.5.0
```

```bash
git tag v0.5.0
```

```bash
git push origin v0.5.0
```

- **Uma versão já publicada tem problema:** não reaproveite o número. Corrija na `main` e publique a
  próxima (`npm version patch`). Os apps instalados só atualizam para versões maiores que a deles.

### Atualização automática

O app usa o [tauri-plugin-updater](https://v2.tauri.app/plugin/updater/): ao abrir (e a cada 6 horas)
lê `latest.json` da **última release publicada** e oferece a versão nova na barra de status e em
**Configurações → Atualizações**. Rascunhos não contam, então nada chega aos usuários antes do
**Publish release**. Funciona no Windows, no macOS e no Linux (AppImage, `.deb` e `.rpm`).

Os pacotes de atualização são assinados. A chave pública fica em `src-tauri/tauri.conf.json`
(`plugins.updater.pubkey`) e a privada **nunca** vai para o repositório:

- secret `TAURI_SIGNING_PRIVATE_KEY` no GitHub: conteúdo do arquivo da chave privada;
- secret `TAURI_SIGNING_PRIVATE_KEY_PASSWORD`: só se a chave tiver senha.

> Guarde um backup da chave privada (por exemplo, num gerenciador de senhas). Sem ela não dá para
> assinar novas versões, e quem já instalou o app deixa de receber atualizações (seria preciso
> reinstalar manualmente). O secret do GitHub não serve de backup: ele não pode ser lido de volta.

Para gerar um par novo: `npx tauri signer generate -w ~/.tauri/reqlab-updater.key` e troque a `pubkey`
(só faça isso se a chave antiga foi perdida ou vazou: os apps já instalados não aceitarão pacotes da chave nova).

## CI

Todo pull request (e todo push na `main`) roda `.github/workflows/ci.yml`:

- `npm run version:check`: versão igual em `package.json`, `Cargo.toml` e `Cargo.lock`;
- `npm run build` (TypeScript + Vite) e `npm test` (Vitest, em `src/lib/*.test.ts`);
- `cargo clippy -D warnings` e `cargo test` em Linux, Windows e macOS.

## Configurações

Abra pelo ícone de engrenagem no rodapé da sidebar ou com **Ctrl+,**:

- **Modo compacto**: define `data-density="compact"` no `<html>`, e as classes `compact:` reduzem espaçamentos e tamanhos
- **Cantos arredondados**: quando desativado, define `data-corners="square"` e zera as variáveis `--radius-*`
- **Cor de destaque**: 9 cores prontas ou uma cor personalizada. Ela sobrescreve `--color-accent` em runtime
- **Idioma**: English, Português ou Español
- **Restaurar dados de exemplo**: recarrega os exemplos da Fake Store API

![Configurações](docs/settings.png)

## Exemplos

As coleções iniciais usam a [Fake Store API](https://fakestoreapi.com/docs) (`{{base_url}}` = `https://fakestoreapi.com`):
listar, buscar, criar, atualizar e excluir produtos, listar categorias, carrinhos, usuários e login (que retorna um JWT).
As operações de escrita são simuladas pela API.

## Rodar no Windows

Pré-requisitos: [Node.js](https://nodejs.org) 20+, [Rust](https://rustup.rs) (toolchain MSVC) e a carga
"Desktop development with C++" do Visual Studio Build Tools. O WebView2 já vem no Windows 10/11.

> Se o projeto estiver no WSL, copie-o para uma pasta do Windows (sem `node_modules`, `dist` e
> `src-tauri/target`) e rode os comandos no PowerShell.

```powershell
npm install
npm run tauri dev      # desenvolvimento
npm run tauri build    # gera .msi e .exe em src-tauri/target/release/bundle
```

No Linux (Ubuntu/Debian), instale antes as dependências de build e gere os pacotes:

```bash
sudo apt install libwebkit2gtk-4.1-dev libgtk-3-dev libayatana-appindicator3-dev librsvg2-dev libxdo-dev libssl-dev libdbus-1-dev patchelf file
```

```bash
npm run tauri build -- --bundles deb,rpm,appimage
```

`npm run dev` abre só a interface no navegador (http://localhost:1420). Nesse modo as requisições
usam `fetch` e ficam sujeitas a CORS.

## Segurança

- **CSP restrita** (`src-tauri/tauri.conf.json`): só scripts, fontes e imagens do próprio app; nenhuma conexão de rede pelo WebView além do IPC do Tauri
- **`freezePrototype`** ativado, contra poluição de protótipo
- **Permissões mínimas**: só as de janela (minimizar, maximizar, fechar, arrastar); nenhum plugin extra
- **`send_request`**: aceita só `http`/`https`, com timeout de 30 s (10 s para conectar) e limite de 50 MB por resposta
- Tokens e senhas ainda ficam em texto no armazenamento local do WebView; mover para o Gerenciador de Credenciais do Windows é o próximo passo

## Atalhos

Clique com o botão direito numa aba, numa requisição ou numa coleção para renomear, duplicar, excluir ou fechar abas. Duplo clique também renomeia.

| Ação | Tecla |
|---|---|
| Enviar | Ctrl+Enter |
| Salvar | Ctrl+S |
| Salvar tudo | Ctrl+Shift+S |
| Buscar | Ctrl+K |
| Nova requisição | Ctrl+N |
| Fechar aba | Ctrl+W |
| Fechar todas as abas | Ctrl+Shift+W |
| Renomear requisição ativa | F2 |
| Próxima aba | Ctrl+Tab |
| Configurações | Ctrl+, |

## Estrutura

```
src/
  App.tsx                 layout e atalhos
  store.ts                coleções, abas, rascunhos, ambientes, histórico
  lib/http.ts             interpolação de {{vars}}, montagem da URL, cURL, envio
  lib/seed.ts             dados iniciais (Fake Store API)
  i18n.ts                 traduções en/pt/es + hook useT()
  components/             Sidebar, TopBar, RequestHeader, RequestPanel, ResponsePanel, SettingsPage…
src-tauri/
  src/lib.rs              comando `send_request` (reqwest)
  tauri.conf.json         janela 1440×900 sem decorações; versão lida do package.json
scripts/
  sync-version.mjs        copia a versão do package.json para Cargo.toml/Cargo.lock (`--check` só confere)
.github/workflows/
  ci.yml                  verificações de cada pull request
  release.yml             instaladores + release em rascunho a cada tag `v*`
```
