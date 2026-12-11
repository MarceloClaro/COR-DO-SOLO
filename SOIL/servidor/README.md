# Servidor de coleta (Google Apps Script)

Recebe as análises que o APK envia todo dia às 12 h (só com o consentimento de quem usa o app). Ele:

- grava as análises numa planilha do Google, uma linha por análise, sem duplicar;
- guarda a miniatura da foto no Drive, só no nível de consentimento "resultados e foto";
- manda todo dia às 12 h um e-mail com o resumo e dois anexos, CSV e JSONL.

Custa zero e usa só uma conta Google. O e-mail vai para o dono do script, então nenhum endereço fica no código.

```
celular (12 h, com internet)  ──POST JSON──▶  Web App /exec  ──▶  planilha "analises"
                                                    │                 miniaturas no Drive
                                     gatilho 12 h ──┴──▶  e-mail: resumo + CSV + JSONL
```

## Instalar (uns 5 minutos)

1. Entre em <https://script.google.com> com a conta que vai receber os dados e clique em **Novo projeto**.
2. Apague o conteúdo de `Código.gs`, cole o arquivo [`coleta_apps_script.gs`](coleta_apps_script.gs) inteiro e salve.
3. Opcional: em **Configurações do projeto → Propriedades do script**, crie:
   - `FUSO`: fuso do gatilho diário. O padrão é `America/Fortaleza`.
   - `EMAIL_DESTINO`: para mandar o resumo a outro endereço. O padrão é a própria conta.
4. No editor, escolha a função **`configurar`** e clique em **Executar**.
   - O Google pede autorização para Planilhas, Drive, envio de e-mail e gatilhos.
   - Se aparecer "o Google não verificou este app", clique em **Avançado → Acessar** (o script é seu).
   - A função cria a planilha "GeoMaker Solo – análises recebidas", a pasta das miniaturas e o gatilho das 12 h.
   - Pode rodar `configurar` de novo sem problema: ela não duplica nada.
5. Clique em **Implantar → Nova implantação**. Em tipo, escolha **App da Web** e preencha:
   - Executar como: **Eu**
   - Quem pode acessar: **Qualquer pessoa**

   Clique em **Implantar** e copie a URL que termina em `/exec`.
6. Teste a URL no navegador. Deve aparecer `{"ok":true,"servico":"GeoMaker Solo – coleta","esquema":1}`.
7. Cole a URL em [`../web/coleta.json`](../web/coleta.json), no campo `endpoint`, e gere o APK de novo:

   ```bash
   ANDROID_HOME=/caminho/do/android-sdk bash ferramentas/construir_apk.sh
   ```

Para atualizar o script sem trocar a URL, use **Implantar → Gerenciar implantações → editar (lápis) → Versão: nova versão**.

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
- A planilha e a pasta do Drive são privadas da conta que rodou `configurar`. Compartilhe só com a equipe da pesquisa.

## Arquivos

| Arquivo | O que é |
|---|---|
| `coleta_apps_script.gs` | O servidor: `configurar`, `doGet`, `doPost` e `resumoDiario` |
| `../tests/js/apps_script.test.js` | Teste com os serviços do Google simulados: gatilho das 12 h, duplicatas, consentimento e e-mail |
