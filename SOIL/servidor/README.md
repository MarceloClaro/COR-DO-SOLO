# Servidor de coleta (Google Apps Script)

Recebe as análises que o APK envia todo dia às 12 h (só com o consentimento de quem usa o app). Ele:

- grava as análises numa planilha do Google, uma linha por análise, sem duplicar;
- guarda a miniatura da foto no Drive, só no nível de consentimento "resultados e foto";
- manda todo dia às 12 h um e-mail com o resumo e dois anexos, CSV e JSONL;
- se você configurar, manda o mesmo resumo, automaticamente, para o WhatsApp do autor (+55 88 98158-7145). Pela API oficial da Meta, o CSV do dia vai anexado.

Custa zero e usa só uma conta Google. O e-mail vai para o dono do script, então nenhum endereço fica no código.

```
celular (12 h, com internet)  ──POST JSON──▶  Web App /exec  ──▶  planilha "analises"
                                                    │                 miniaturas no Drive
                                     gatilho 12 h ──┴──▶  e-mail: resumo + CSV + JSONL
                                                      └──▶  WhatsApp: resumo (+ CSV pela API da Meta)
```

## Instalar (3 passos, uns 3 minutos)

Use a conta Google que vai receber os dados. Não é preciso rodar nada no editor: o primeiro acesso à URL cria a planilha "GeoMaker Solo – análises recebidas", a pasta das miniaturas e o gatilho das 12 h.

1. Abra <https://script.new>. É um projeto novo do Apps Script.
2. Apague o conteúdo do editor e cole o código deste link (Ctrl+A, Ctrl+C):
   <https://raw.githubusercontent.com/MarceloClaro/COR-DO-SOLO/master/SOIL/servidor/coleta_apps_script.gs>.
   Salve com Ctrl+S.
3. Clique em **Implantar → Nova implantação**. Na engrenagem, escolha **App da Web** e preencha:
   - Executar como: **Eu**
   - Quem pode acessar: **Qualquer pessoa**

   Clique em **Implantar → Autorizar acesso** e escolha a sua conta.
   - Se aparecer "o Google não verificou este app", clique em **Avançado → Acessar** (o script é seu).
   - Copie a URL que termina em `/exec`.

Depois:

- Abra a URL no navegador. Deve aparecer `{"ok":true,...,"configurado":true}`, e a planilha surge no seu Drive.
- Cole a URL em [`../web/coleta.json`](../web/coleta.json), no campo `endpoint`, e gere o APK de novo:

  ```bash
  ANDROID_HOME=/caminho/do/android-sdk bash ferramentas/construir_apk.sh
  ```

Se a URL responder com um pedido de autorização, abra o editor, escolha a função **`configurar`**, clique em **Executar** e autorize. Isso só é preciso uma vez.

Opcional: em **Configurações do projeto → Propriedades do script**, você pode criar duas propriedades:
- `FUSO`: fuso do gatilho. O padrão é `America/Fortaleza`.
- `EMAIL_DESTINO`: endereço do resumo. O padrão é a conta que publicou.

Para atualizar o script sem trocar a URL, use **Implantar → Gerenciar implantações → editar (lápis) → Versão: nova versão**.

## WhatsApp automático (opcional)

O celular não pode mandar WhatsApp sozinho: o Android e o WhatsApp exigem que alguém toque em enviar. Por isso o envio automático sai daqui, do servidor, junto com o e-mail das 12 h.

- **Destino padrão:** o WhatsApp do autor, `5588981587145`, o mesmo do app. Para outro número, crie a propriedade `WHATSAPP_DESTINO` (aceita `+55 (88) 98158-7145`).
- **Desligado até você configurar.** As chaves ficam nas **Propriedades do script**, nunca no código nem no APK.
- **Uma falha no WhatsApp não impede o e-mail.** O e-mail do dia diz se a mensagem saiu, e a propriedade `WHATSAPP_ULTIMO` guarda o último resultado.
- **Escolha um dos caminhos abaixo.** Se houver chaves de mais de um, vale a ordem Meta → Green-API → CallMeBot. O Telegram é um canal à parte e pode ir junto.

### Qual escolher (opções gratuitas, conferidas em 11/12/2026)

| Caminho | Custo | CSV anexado | Oficial | Observações |
|---|---|---|---|---|
| **C – Green-API**, plano Developer | grátis, sem prazo | sim | não | Liga um número de WhatsApp pelo QR code, como o WhatsApp Web. Conversa com até 3 contatos por mês. Há risco de bloqueio do número. |
| **B – CallMeBot** | grátis | não, só o texto e o link da planilha | não | Só manda para o próprio número que ativou a chave. |
| **D – Telegram** (bot) | grátis | sim, até 50 MB | sim | Não é WhatsApp, mas é a via oficial e gratuita com anexo. Vai junto com o WhatsApp e o e-mail. |
| **A – Meta (WhatsApp Cloud API)** | pago por mensagem de modelo | sim | sim | Desde 1º/10/2026 há 1.000 mensagens de serviço grátis por mês, mas o resumo diário é iniciado pela empresa e usa modelo, que a Meta cobra. Exige forma de pagamento. |

Para quem quer o CSV no WhatsApp sem pagar, a recomendação é o **caminho C (Green-API)** com um número de WhatsApp reserva como remetente (um chip barato ou um número fixo com WhatsApp Business). Em segundo lugar, o **B (CallMeBot)**. O Telegram (D) é a alternativa oficial.

### Caminho A – WhatsApp Cloud API (Meta, oficial): resumo + CSV anexado

Precisa de uma conta Meta Business e de um número de WhatsApp Business. Esse número é o remetente e não pode ser o mesmo número pessoal que recebe.

1. Em <https://developers.facebook.com>, crie um app do tipo **Empresa** e adicione o produto **WhatsApp**.
2. Em **WhatsApp → Configuração da API**, anote o **ID do número de telefone** (Phone number ID).
3. Crie um **token permanente**: Configurações da empresa → Usuários do sistema → gerar token com a permissão `whatsapp_business_messaging`.
4. No **WhatsApp Manager → Modelos de mensagem**, crie um modelo e espere a aprovação:
   - categoria **Utilidade**, idioma **Português (BR)**, nome por exemplo `resumo_geomaker`;
   - **Cabeçalho:** Documento;
   - **Corpo**, com 3 variáveis:

     ```
     GeoMaker Solo: {{1}} análises novas recebidas em {{2}}. {{3}} O CSV do dia está anexado.
     ```

   O modelo é necessário porque a empresa só pode iniciar conversa com um modelo aprovado. Mensagem livre só vale nas 24 h seguintes a uma mensagem sua para o número da empresa.
5. Em **Configurações do projeto → Propriedades do script**, crie:

| Propriedade | Valor |
|---|---|
| `WHATSAPP_TOKEN` | o token permanente |
| `WHATSAPP_PHONE_ID` | o ID do número de telefone |
| `WHATSAPP_MODELO` | o nome do modelo, ex.: `resumo_geomaker` |
| `WHATSAPP_IDIOMA` | opcional; padrão `pt_BR` |
| `WHATSAPP_ANEXO` | opcional; `nao` se o seu modelo não tiver cabeçalho de documento |
| `WHATSAPP_VERSAO_API` | opcional; padrão `v26.0` |

### Caminho B – CallMeBot: só o resumo em texto, gratuito

Serviço de terceiros, gratuito, para uso pessoal. Só manda mensagens para o próprio número que pediu a chave.

1. Siga as instruções de <https://www.callmebot.com> (WhatsApp API) **no celular que vai receber**: salvar o contato do bot e mandar a mensagem de ativação. A chave (`apikey`) chega por WhatsApp.
2. Crie a propriedade `WHATSAPP_APIKEY` com essa chave.

O texto leva as contagens por classe e bioma e o link da planilha. Ele passa pelos servidores da CallMeBot, e por isso não leva coordenadas nem o CSV. Sem anexo, o CSV continua chegando pelo e-mail.

### Caminho C – Green-API: resumo + CSV anexado, plano gratuito

API não oficial que usa um número de WhatsApp comum, ligado como aparelho conectado, igual ao WhatsApp Web. O plano **Developer** é gratuito e não expira. Ele manda mensagens e arquivos sem limite de quantidade, mas só conversa com 3 contatos por mês, o que basta para o resumo diário.

1. Crie a conta em <https://green-api.com> e uma instância no plano **Developer**.
2. No painel da instância, leia o **QR code** com o WhatsApp do número que vai **mandar** o resumo (Aparelhos conectados → Conectar um aparelho).
   - Use um número reserva. Mandar do próprio número do autor para ele mesmo cai na conversa "Você" e pode não gerar notificação.
3. Copie do painel o `idInstance`, o `apiTokenInstance` e o `apiUrl`, por exemplo `https://7103.api.greenapi.com`.
4. Crie as propriedades do script:

| Propriedade | Valor |
|---|---|
| `GREENAPI_ID` | o `idInstance` |
| `GREENAPI_TOKEN` | o `apiTokenInstance` |
| `GREENAPI_URL` | o `apiUrl` do painel. O padrão é `https://api.green-api.com`. |
| `GREENAPI_MEDIA_URL` | Opcional. O `mediaUrl` do painel. O padrão é o `apiUrl` com `media` no lugar de `api`. |
| `WHATSAPP_ANEXO` | Opcional. Com `nao`, vai só o texto. |

O CSV vai pelo `sendFileByUpload`, com o resumo na legenda (até 1.024 caracteres). Se o arquivo for recusado, o script manda o texto pelo `sendMessage` e anota o aviso em `WHATSAPP_ULTIMO`.

**Cuidados.** O WhatsApp não autoriza esse tipo de integração, e o número ligado pode ser bloqueado. O CSV passa pelos servidores da Green-API. Para dados sensíveis, prefira `WHATSAPP_ANEXO` = `nao`. Nesse caso vai só o texto, e o CSV continua no e-mail.

### Caminho D – Telegram: CSV como documento, oficial e gratuito

1. No Telegram, abra o **@BotFather**, mande `/newbot` e guarde o **token** que ele devolve.
2. Mande qualquer mensagem para o seu bot. Depois abra no navegador `https://api.telegram.org/bot<TOKEN>/getUpdates` e anote o número em `"chat":{"id": ...}`.
3. Crie as propriedades `TELEGRAM_TOKEN` e `TELEGRAM_CHAT_ID`.
4. No editor, execute **`testarTelegram`**.

O CSV vai pelo `sendDocument` (até 50 MB), com o resumo na legenda. O resultado fica em `TELEGRAM_ULTIMO`, e o e-mail do dia diz se a mensagem saiu.

### Ativar e testar

1. Depois de salvar as propriedades, abra o editor, escolha a função **`testarWhatsApp`** e clique em **Executar**.
   - A primeira vez pede uma nova autorização: o script agora acessa um serviço externo.
   - O resultado aparece no registro de execução: "Mensagem de teste enviada…" ou o erro da API.
2. Se a mensagem não chegar a um número brasileiro antigo, teste `WHATSAPP_DESTINO` sem o 9 depois do DDD (`558881587145`). Algumas contas antigas foram registradas no WhatsApp assim.
3. Para pausar sem apagar as chaves, crie `WHATSAPP_DESLIGADO` = `sim`.

**Privacidade.** O CSV tem coordenadas e o código pseudônimo do aparelho. Pela API da Meta ele transita pelos servidores da Meta e fica no WhatsApp do celular que recebe. É o mesmo cuidado do e-mail: o celular do autor guarda dados da pesquisa. Se preferir não levar o CSV ao WhatsApp, use `WHATSAPP_ANEXO` = `nao` ou o caminho B.

## Sem servidor

Se `endpoint` ficar vazio, às 12 h o celular mostra a notificação "N análises novas para a pesquisa". Ela abre o e-mail com um arquivo JSON anexado, endereçado ao `email_destino` de `coleta.json`. A pessoa só toca em enviar.

Esse arquivo serve direto para `ferramentas/preparar_metatreino.py`, como o JSONL do e-mail diário.

## Como o envio funciona no celular

- `Coleta.agendar` arma um alarme para as 12 h (AlarmManager, janela de 20 min, sem permissão de alarme exato).
- O alarme agenda um trabalho com o JobScheduler, que espera haver internet, tenta de novo com intervalo crescente e sobrevive a reinícios.
- O trabalho manda no máximo 100 análises por vez e marca cada uma como enviada quando o servidor responde.
- As análises ficam em SQLite (`coleta.db`) até serem enviadas. Sem consentimento, nada sai do aparelho.
- O app no navegador não envia nada sozinho: lá o banco sai pelo botão **Exportar banco (JSONL)** em "Sobre".

## Limites da conta gratuita do Google

| Recurso | Limite | Efeito |
|---|---|---|
| Destinatários de e-mail por dia | 100 | Sobra: é 1 e-mail por dia |
| Chamadas UrlFetch por dia | 20 mil | O WhatsApp e o Telegram usam 1 a 3 por dia |
| Tempo de gatilhos por dia | 90 min | O resumo diário leva segundos |
| Tempo por execução | 6 min | Cada envio leva no máximo 500 análises |
| Células por planilha | 10 milhões | Cerca de 380 mil análises com 26 colunas |
| Drive | 15 GB, compartilhados com o Gmail | Cada miniatura de 160 px tem poucos kB |

Fonte: [Quotas for Google Services](https://developers.google.com/apps-script/guides/services/quotas). Os limites mudam; confira lá.

## Segurança e privacidade

- A URL `/exec` fica dentro do APK, então qualquer pessoa pode descobri-la. Por isso o script:
  - confere o esquema e o tamanho de cada envio;
  - recusa lotes com mais de 500 análises e fotos com mais de 300 kB;
  - ignora análises com id repetido.
- Uma chave secreta no APK não resolveria: ela também seria extraída do APK.
- Os dados chegam com um código pseudônimo do aparelho (`ap-…`), nunca com nome, e-mail ou telefone.
  - A pessoa vê esse código em "Sobre" e pode pedir para consultar ou apagar os seus dados (LGPD, art. 18). Para isso, filtre a planilha pela coluna `aparelho`.
- As coordenadas de GPS podem identificar uma propriedade rural.
  - Não publique a planilha.
  - Para divulgar os dados, arredonde as coordenadas ou agregue por município.
- A planilha e a pasta do Drive são privadas da conta que publicou o script. Compartilhe só com a equipe da pesquisa.

## Arquivos

| Arquivo | O que é |
|---|---|
| `coleta_apps_script.gs` | O servidor: `doGet` e `doPost` (que se configuram no primeiro acesso), `configurar`, `resumoDiario` e `testarWhatsApp` |
| `../tests/js/apps_script.test.js` | Teste com os serviços do Google simulados: gatilho das 12 h, duplicatas, consentimento, e-mail e WhatsApp (Meta e CallMeBot) |
