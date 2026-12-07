package com.stevechat;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.stevechat.config.DatabaseUrlEnvironmentPostProcessor;
import com.stevechat.service.FirebaseTokenVerifierService;
import com.stevechat.service.PasswordRecoveryService;
import com.stevechat.service.SupabaseService;
import org.junit.jupiter.api.Test;
import org.springframework.boot.SpringApplication;
import org.springframework.boot.builder.SpringApplicationBuilder;
import org.springframework.context.ConfigurableApplicationContext;
import org.springframework.core.env.MapPropertySource;
import org.springframework.mock.env.MockEnvironment;

import java.util.Map;

import static org.junit.jupiter.api.Assertions.*;

class SupabaseConfigTest {

    @Test
    void applicationBootsAndWiresSupabaseService() {
        try (ConfigurableApplicationContext ctx = new SpringApplicationBuilder(GioChatApplication.class)
                .run("--server.port=0")) {
            SupabaseService service = ctx.getBean(SupabaseService.class);
            assertNotNull(service);
            assertEquals("media", service.getStorageBucket());
            assertTrue(service.getJwksUrl().isBlank() || service.getJwksUrl().contains(".well-known/jwks.json"));

            PasswordRecoveryService recoveryService = ctx.getBean(PasswordRecoveryService.class);
            assertNotNull(recoveryService);

            FirebaseTokenVerifierService firebaseVerifier = ctx.getBean(FirebaseTokenVerifierService.class);
            assertNotNull(firebaseVerifier);
            assertNull(firebaseVerifier.verifyIdToken("invalid.token.value"));
        }
    }

    @Test
    void supabaseServiceReadsFallbackAndBucketDefaults() {
        SupabaseService service = new SupabaseService(new ObjectMapper());
        assertEquals("media", service.getStorageBucket());
        assertNotNull(service.getPublicStatus());
    }

    @Test
    void normalizesSupabaseTransactionPoolerUrl() {
        MockEnvironment env = new MockEnvironment();
        env.getPropertySources().addFirst(new MapPropertySource("testInput", Map.of(
                "DATABASE_URL", "postgresql://postgres.myref:secret%40pass@aws-0-eu-central-1.pooler.supabase.com:6543/postgres"
        )));

        new DatabaseUrlEnvironmentPostProcessor().postProcessEnvironment(env, new SpringApplication(GioChatApplication.class));

        assertEquals(
                "jdbc:postgresql://aws-0-eu-central-1.pooler.supabase.com:6543/postgres?sslmode=require&prepareThreshold=0",
                env.getProperty("spring.datasource.url")
        );
        assertEquals("postgres.myref", env.getProperty("spring.datasource.username"));
        assertEquals("secret@pass", env.getProperty("spring.datasource.password"));
        assertEquals("org.postgresql.Driver", env.getProperty("spring.datasource.driver-class-name"));
        assertEquals("org.hibernate.dialect.PostgreSQLDialect", env.getProperty("spring.jpa.database-platform"));
    }
}
