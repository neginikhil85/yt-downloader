const { initCrashReporter } = require('./src/main/services/crashReporter');
initCrashReporter();

const { bootstrapApplication } = require('./src/main/appBootstrap');
bootstrapApplication();
