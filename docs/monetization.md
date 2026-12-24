# Monetización de ProMeetHub

## Estado implementado

- Wallet entero por usuario y ledger inmutable con claves de idempotencia.
- Paquetes administrables almacenados en Prisma.
- Historial de compras y movimientos.
- Facturacion privada por intervalos completos de 60 segundos desde marcas de tiempo del servidor.
- Cobro y acreditacion de creador dentro de transacciones serializables.
- Reserva de credito con liberacion al cancelar o finalizar.
- Heartbeat de facturacion `/api/v1/private-sessions/:privateSessionId/billing`.
- Endpoints de compra, ordenes y webhook.
- Filtros backend de Discover por genero declarado, edad, pais y presencia.
- Tienda `/settings/coins`.
- Metricas financieras ampliadas en `/api/v1/admin/metrics`.
- Ajustes administrativos persistentes y ajustes de wallet auditados.
- Actualizacion de saldo por Socket.IO.

## Adaptacion al sitio actual

En el sitio vigente, `/social` y `/social/user/[userId]` usan `/calls/direct` y
`/calls/:sessionId/token`; estas llamadas sociales deben seguir siendo gratuitas. Las
sesiones pagas existentes son otra ruta de dominio: `/private-sessions/requests`,
`/private-sessions/:privateSessionId/token` y `/private-sessions/:privateSessionId/end`.
No se debe conectar el cobro a `/rooms` ni a las llamadas sociales gratuitas.

El saldo y el acceso a la tienda se muestran desde la navegacion compartida `Nav`, y la
tienda `/settings/coins` usa las traducciones `es`/`en` actuales y el sistema de componentes
vigente. El siguiente paso de producto es añadir el marketplace de creadores verificados y
las pantallas de solicitudes entrantes/salientes, y solo entonces crear una ruta propia para
la sesión privada pagada usando `CallRoom` y `ChatBox`.

### Bloqueos antes de habilitar llamadas pagadas en producción

- Ninguna página actual pasa `billingEndpoint` a `CallRoom`; por ahora el heartbeat del
  navegador no se ejecuta y no hay flujo web de solicitudes/aceptación de sesiones privadas.
- El backend empieza `billingStartedAt` al emitir el primer token LiveKit, no al recibir
  confirmación confiable de que ambos participantes están realmente conectados. La
  integración debe cambiar a eventos LiveKit firmados (`participant_joined/left`) y pausar
  el reloj ante desconexiones.
- `CreditPackage.priceUsdCents` es un importe en USD, mientras `MERCADOPAGO_CURRENCY`
  predetermina UYU. El checkout actual no aplica una conversión auditada ni captura el monto
  real en moneda local en la orden; por tanto, no habilitar cobros UYU hasta implementar
  cotización/configuración de precios por moneda y guardar el monto/currency exactos.
- Los webhooks actualizan órdenes a `REFUNDED` o `CHARGEBACK`, pero no escriben un
  movimiento compensatorio ni revocan créditos gastados. El proceso de reembolso/contracargo
  todavía necesita un ledger compensatorio idempotente y reglas para saldos ya consumidos.
- La compra demo acredita créditos en desarrollo; no es una simulación de proveedor
  verificado. Mantenerla deshabilitada en producción.

Por eso el estado actual debe tratarse como una base integrada parcialmente, no como una
monetizacion lista para usuarios reales. Secuencia recomendada: marketplace y estados UI →
webhook LiveKit firmado y facturación pausada/reanudable → pruebas concurrentes →
proveedor sandbox con importes en moneda real → revisión comercial/legal → producción.

## Modelo de facturacion

La facturacion se ejecuta solo cuando una sesion privada pasa a `ACTIVE`. El servidor toma
`lastBilledAt`, calcula los minutos completos transcurridos y descuenta `rateCreditsPerMinute`
por cada minuto completo. Los intervalos parciales no generan cobro hasta completar 60
segundos. El endpoint de cierre factura el ultimo intervalo completo si todavia queda saldo.

Cada intervalo utiliza una clave unica de idempotencia y crea un registro auditable.
Si el saldo disponible no alcanza el siguiente intervalo, el endpoint responde
`exhausted: true`; el cliente finaliza la llamada.

## Pagos

La arquitectura usa `PaymentProvider`. El proveedor demo existe solamente para desarrollo y
pruebas. Esta bloqueado automaticamente en `NODE_ENV=production`.

Mercado Pago Uruguay es el proveedor preparado para integracion real. Esta disponible por
Checkout Pro y soporta tarjetas, cuenta Mercado Pago y medios locales segun configuracion
activa. Antes de cobrar en produccion se requieren:

1. Cuenta Mercado Pago Vendedor verificada.
2. Una aplicacion creada en el panel de desarrolladores.
3. `MERCADOPAGO_ACCESS_TOKEN` de produccion.
4. `MERCADOPAGO_WEBHOOK_SECRET`.
5. Revision manual del modelo de videochat y venta de creditos virtuales.
6. URL HTTPS publica para `PAYMENTS_WEBHOOK_URL`.
7. URLs HTTPS de success, failure y pending.

Los fondos quedan en el saldo/liquidacion de Mercado Pago, no se acreditan automaticamente
a una tarjeta solo por estar asociada a la cuenta. La retirada, resolucion de fondos y
transferencia bancaria dependen de la cuenta y reglas vigentes de Mercado Pago Uruguay.
Las comisiones, plazos de liquidacion y medios disponibles deben confirmarse en la cuenta
comercial antes de produccion.

Referencias oficiales consultadas:

- https://www.mercadopago.com.uy/developers/es/docs/checkout-pro/landing
- https://www.mercadopago.com.uy/developers/es/docs/checkout-api/landing

El proveedor compara importe, moneda y `external_reference` con la orden local. Los webhooks
duplicados son protegidos por `providerEventId`, clave de compra y transaccion de wallet.

## Variables de entorno

```text
PAYMENTS_MODE=demo|mercadopago
MERCADOPAGO_ACCESS_TOKEN=
MERCADOPAGO_WEBHOOK_SECRET=
MERCADOPAGO_CURRENCY=UYU
PAYMENTS_SUCCESS_URL=
PAYMENTS_FAILURE_URL=
PAYMENTS_PENDING_URL=
PAYMENTS_WEBHOOK_URL=
NEXT_PUBLIC_ADSENSE_ENABLED=false
NEXT_PUBLIC_ADSENSE_PUBLISHER_ID=
```

## Google AdSense

No se habilita publicidad hasta obtener aprobacion. La elegibilidad no debe presumirse:
el contenido incluye perfiles, chat y videollamadas, y el sitio debe demostrar contenido
legitimo, seguridad, privacidad, consentimiento y cumplimiento de edad.

Google permite menos inventario o rechaza la monetizacion en determinados contenidos
restringidos. Tampoco se deben colocar anuncios durante llamadas ni cerca de controles.
Las politicas oficiales indican que los clics deben ser genuinos y prohiben compensar a
usuarios por visualizar o pulsar anuncios.

Referencias oficiales consultadas:

- https://support.google.com/adsense/answer/48182?hl=es
- https://support.google.com/adsense/answer/9335564?hl=es

## Endpoints principales

- `GET /api/v1/profiles` — Discover con filtros backend.
- `GET /api/v1/wallet`
- `GET /api/v1/wallet/transactions`
- `GET /api/v1/payments/packages`
- `POST /api/v1/payments/purchase`
- `GET /api/v1/payments/orders`
- `POST /api/v1/payments/webhooks/:provider`
- `POST /api/v1/private-sessions/:privateSessionId/billing`
- `POST /api/v1/private-sessions/:privateSessionId/end`
- `GET /api/v1/admin/metrics`
- `PATCH /api/v1/admin/settings/commission`
- `POST /api/v1/admin/users/:id/wallet-adjustment`

## Pruebas ejecutadas

- Validacion Zod: 11 pruebas aprobadas.
- Facturacion/intervalos API: 2 pruebas aprobadas.
- Typecheck completo del monorepo: aprobado.
- Build web Next.js: aprobado.
- Build API: aprobado despues de liberar el proceso de desarrollo que bloqueaba Prisma.
- Migracion Prisma `20261222000000_monetization_hardening`: aplicada correctamente.

## Pendientes externos

- Credenciales reales de Mercado Pago.
- Aprobacion comercial del modelo de videochat y creditos virtuales.
- Confirmacion de comisiones y liquidacion con Mercado Pago Uruguay.
- Reembolso automatizado y contracargo completo con reglas del proveedor.
- Aprobacion de Google AdSense y ausencia de contenido incompatible.
- Prueba Playwright automatizada completa de compra y llamada bajo infraestructura real.
