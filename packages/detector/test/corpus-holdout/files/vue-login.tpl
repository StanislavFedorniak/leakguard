<script setup lang="ts">
const form = reactive({ email: '', password: '', rememberToken: false });
const passwordRules = [(v: string) => v.length >= 8 || t('login.passwordTooShort')];
</script>
<template>
  <input v-model="form.password" type="password" autocomplete="current-password" />
</template>
