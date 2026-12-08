const ENVIRONMENTS = Object.freeze(['qa', 'production']);
const TEMPERATURE_SOURCES = Object.freeze(['simulated', 'measured']);
const FAN_MODES = Object.freeze(['manual', 'auto']);
const FAN_STATES = Object.freeze(['on', 'off']);

const ACTIVITY_EVENT_TYPES = Object.freeze([
  'fan.command.requested',
  'fan.command.acknowledged',
  'fan.command.failed',
  'fan.command.timeout',
  'fan.settings.updated'
]);

const FAN_COMMAND_EVENT_TYPES = Object.freeze([
  'fan.command.requested',
  'fan.command.acknowledged',
  'fan.command.failed',
  'fan.command.timeout'
]);

const COLLECTIONS = Object.freeze({
  TEMPERATURE_READINGS: 'temperature_readings',
  ACTIVITY_EVENTS: 'activity_events',
  DEVICE_SETTINGS: 'device_settings',
  RFID_CARDS: 'rfid_cards'
});

const TEMPERATURE_READINGS_VALIDATOR = {
  $jsonSchema: {
    bsonType: 'object',
    required: [
      'schemaVersion',
      'messageId',
      'deviceId',
      'environment',
      'source',
      'temperatureC',
      'measuredAt',
      'receivedAt'
    ],
    properties: {
      schemaVersion: {
        bsonType: ['int', 'long'],
        enum: [1]
      },
      messageId: {
        bsonType: 'string',
        minLength: 1
      },
      deviceId: {
        bsonType: 'string',
        minLength: 1
      },
      environment: {
        bsonType: 'string',
        enum: ENVIRONMENTS
      },
      source: {
        bsonType: 'string',
        enum: TEMPERATURE_SOURCES
      },
      temperatureC: {
        bsonType: ['double', 'int', 'long', 'decimal']
      },
      measuredAt: {
        bsonType: 'date'
      },
      receivedAt: {
        bsonType: 'date'
      }
    }
  }
};

const ACTIVITY_EVENTS_VALIDATOR = {
  $jsonSchema: {
    bsonType: 'object',
    required: [
      'schemaVersion',
      'eventId',
      'deviceId',
      'environment',
      'eventType',
      'occurredAt',
      'details'
    ],
    properties: {
      schemaVersion: {
        bsonType: ['int', 'long'],
        enum: [1]
      },
      eventId: {
        bsonType: 'string',
        minLength: 1
      },
      deviceId: {
        bsonType: 'string',
        minLength: 1
      },
      environment: {
        bsonType: 'string',
        enum: ENVIRONMENTS
      },
      eventType: {
        bsonType: 'string',
        enum: ACTIVITY_EVENT_TYPES
      },
      commandId: {
        bsonType: 'string',
        minLength: 1
      },
      occurredAt: {
        bsonType: 'date'
      },
      details: {
        bsonType: 'object'
      }
    },
    oneOf: [
      {
        properties: {
          eventType: { enum: FAN_COMMAND_EVENT_TYPES }
        },
        required: ['commandId']
      },
      {
        properties: {
          eventType: { enum: ['fan.settings.updated'] }
        }
      }
    ]
  }
};

const DEVICE_SETTINGS_VALIDATOR = {
  $and: [
    {
      $jsonSchema: {
        bsonType: 'object',
        required: ['schemaVersion', 'deviceId', 'environment', 'fan', 'updatedAt'],
        properties: {
          schemaVersion: {
            bsonType: ['int', 'long'],
            enum: [1]
          },
          deviceId: {
            bsonType: 'string',
            minLength: 1
          },
          environment: {
            bsonType: 'string',
            enum: ENVIRONMENTS
          },
          fan: {
            bsonType: 'object',
            required: ['mode', 'onThresholdC', 'offThresholdC'],
            properties: {
              mode: {
                bsonType: 'string',
                enum: FAN_MODES
              },
              onThresholdC: {
                bsonType: ['double', 'int', 'long', 'decimal']
              },
              offThresholdC: {
                bsonType: ['double', 'int', 'long', 'decimal']
              }
            }
          },
          updatedAt: {
            bsonType: 'date'
          }
        }
      }
    },
    {
      $expr: {
        $lt: ['$fan.offThresholdC', '$fan.onThresholdC']
      }
    }
  ]
};

const RFID_CARDS_VALIDATOR = {
  $jsonSchema: {
    bsonType: 'object',
    additionalProperties: false,
    required: ['uid', 'userName', 'permission'],
    properties: {
      _id: {
        bsonType: 'objectId'
      },
      uid: {
        bsonType: 'string',
        pattern: '^(?:[0-9A-F]{8}|[0-9A-F]{14}|[0-9A-F]{20})$'
      },
      userName: {
        bsonType: 'string',
        minLength: 1,
        maxLength: 100
      },
      permission: {
        bsonType: 'bool'
      }
    }
  }
};

const COLLECTION_SPECS = Object.freeze({
  [COLLECTIONS.TEMPERATURE_READINGS]: {
    validator: TEMPERATURE_READINGS_VALIDATOR,
    indexes: [
      {
        name: 'uq_temperature_message',
        key: { environment: 1, deviceId: 1, messageId: 1 },
        unique: true
      },
      {
        name: 'ix_temperature_history',
        key: { environment: 1, deviceId: 1, source: 1, measuredAt: -1 },
        unique: false
      }
    ]
  },
  [COLLECTIONS.ACTIVITY_EVENTS]: {
    validator: ACTIVITY_EVENTS_VALIDATOR,
    indexes: [
      {
        name: 'uq_activity_event',
        key: { environment: 1, deviceId: 1, eventId: 1 },
        unique: true
      },
      {
        name: 'ix_activity_history',
        key: { environment: 1, deviceId: 1, occurredAt: -1 },
        unique: false
      },
      {
        name: 'ix_activity_command',
        key: { environment: 1, deviceId: 1, commandId: 1 },
        unique: false
      }
    ]
  },
  [COLLECTIONS.DEVICE_SETTINGS]: {
    validator: DEVICE_SETTINGS_VALIDATOR,
    indexes: [
      {
        name: 'uq_device_settings',
        key: { environment: 1, deviceId: 1 },
        unique: true
      }
    ]
  },
  [COLLECTIONS.RFID_CARDS]: {
    validator: RFID_CARDS_VALIDATOR,
    indexes: [
      {
        name: 'uniq_rfid_cards_uid',
        key: { uid: 1 },
        unique: true
      }
    ]
  }
});

module.exports = {
  ENVIRONMENTS,
  TEMPERATURE_SOURCES,
  FAN_MODES,
  FAN_STATES,
  ACTIVITY_EVENT_TYPES,
  FAN_COMMAND_EVENT_TYPES,
  COLLECTIONS,
  COLLECTION_SPECS
};
