<script setup lang="ts">
const loginId = ref('');
const password = ref('');
const pending = ref(false);
const error = ref('');
const current = ref<{ loginId: string } | null>(null);
async function signIn() {
  if (pending.value) return;
  pending.value = true;
  error.value = '';
  try {
    const result = await $fetch('/api/auth/login', {
      method: 'POST',
      body: { loginId: loginId.value, password: password.value },
    });
    current.value = result.user;
    password.value = '';
  } catch {
    error.value =
      'ログインできませんでした。ID・パスワードを確認し、試行回数が多い場合はしばらく待ってください。';
  } finally {
    pending.value = false;
  }
}
async function signOut() {
  pending.value = true;
  error.value = '';
  try {
    await $fetch('/api/auth/logout', { method: 'POST', body: {} });
    current.value = null;
  } catch {
    error.value = 'ログアウトできませんでした。もう一度お試しください。';
  } finally {
    pending.value = false;
  }
}
onMounted(async () => {
  try {
    current.value = (await $fetch('/api/auth/me')).user;
  } catch {
    /* An anonymous visit is expected. */
  }
});
</script>
<template>
  <div class="min-h-screen bg-default text-default">
    <main class="mx-auto max-w-md space-y-6 px-6 py-12">
      <div class="flex items-center justify-between gap-4">
        <h1 class="text-2xl font-semibold">ログイン</h1>
        <ThemePicker />
      </div>
      <UAlert
        v-if="error"
        color="neutral"
        variant="outline"
        title="ログインエラー"
        :description="error"
        role="alert"
      />
      <div v-if="current" class="space-y-4">
        <p role="status">{{ current.loginId }} としてログインしています。</p>
        <UButton :loading="pending" :disabled="pending" @click="signOut"
          >ログアウト</UButton
        >
      </div>
      <form v-else class="space-y-6" @submit.prevent="signIn">
        <p>招待時に設定したIDとパスワードを入力してください。</p>
        <UFormField label="ログインID" name="loginId" required>
          <UInput
            v-model="loginId"
            name="loginId"
            autocomplete="username"
            autocapitalize="none"
            :spellcheck="false"
            :disabled="pending"
            required
            class="w-full"
          />
        </UFormField>
        <UFormField label="パスワード" name="password" required>
          <UInput
            v-model="password"
            name="password"
            type="password"
            autocomplete="current-password"
            :disabled="pending"
            required
            class="w-full"
          />
        </UFormField>
        <UButton type="submit" :loading="pending" :disabled="pending"
          >ログイン</UButton
        >
        <p class="text-sm text-muted">
          パスワードを忘れた場合は、管理者に連絡してください。
        </p>
      </form>
    </main>
  </div>
</template>
