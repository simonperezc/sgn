/**
 * Canal de mensajería abstraído (RNF-27, inversión de dependencias): el bot
 * habla con esta interfaz y Telegram es una implementación. WhatsApp sería
 * otra, sin cambiar la conversación.
 */
export const CANAL_MENSAJERIA = Symbol('CANAL_MENSAJERIA');

export interface Boton {
  texto: string;
  /** Lo que vuelve cuando el cliente toca el botón. */
  dato?: string;
  /** Botón que abre un enlace, por ejemplo el pago de Mercado Pago. */
  url?: string;
}

export interface MensajeSaliente {
  texto: string;
  /** Botones debajo del mensaje, por filas. */
  botones?: Boton[][];
  /** Texto del botón para compartir el teléfono (contacto de Telegram). */
  pedirContacto?: string;
}

/** Lo que llega del cliente, ya sin el formato propio del canal. */
export interface MensajeEntrante {
  /** Número de la notificación del canal: crece y no se repite (CP-S5-46). */
  idActualizacion: number;
  chatId: string;
  /** Quién escribió: para comprobar que el contacto es el propio (CP-S5-31). */
  remitenteId: string;
  texto?: string;
  boton?: { id: string; dato: string };
  contacto?: { telefono: string; usuarioId: string | null };
}

export interface CanalMensajeria {
  readonly nombre: string;
  /** Falso si faltan las credenciales: el bot no responde. */
  configurado(): boolean;
  /** Lanza un error si el canal no está disponible (CP-S5-47). */
  enviar(chatId: string, mensaje: MensajeSaliente): Promise<void>;
  /** Avisa que se recibió el toque de un botón (Telegram lo exige). */
  confirmarBoton(idBoton: string): Promise<void>;
}

/** Error del canal sin detalles técnicos (ni el token ni la URL). */
export class CanalNoDisponibleError extends Error {
  constructor(motivo: string) {
    super(`El canal de mensajería no está disponible (${motivo})`);
  }
}
