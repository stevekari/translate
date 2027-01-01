package com.stevechat;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.stevechat.config.DatabaseUrlEnvironmentPostProcessor;
import com.stevechat.entity.User;
import com.stevechat.repository.UserRepository;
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

            // Verify 2-letter and email friend search via JPA UserRepository
            UserRepository userRepo = ctx.getBean(UserRepository.class);
            User searcher = userRepo.save(new User("searcher_one", "searcher@giostex.test", "hashedpw"));
            User target = new User("san_antonio", "antonio.friend@giostex.test", "hashedpw");
            target.setDisplayName("San Antonio");
            User savedTarget = userRepo.save(target);

            // 1. Two-letter search matches display name / username
            assertTrue(userRepo.searchUsers(searcher.getId(), "sa").stream()
                    .anyMatch(u -> u.getId().equals(savedTarget.getId())));
            assertTrue(userRepo.searchUsers(searcher.getId(), "an").stream()
                    .anyMatch(u -> u.getId().equals(savedTarget.getId())));

            // 2. Email search (full email and partial email) matches friend
            assertTrue(userRepo.searchUsers(searcher.getId(), "antonio.friend@giostex.test").stream()
                    .anyMatch(u -> u.getId().equals(savedTarget.getId())));
            assertTrue(userRepo.searchUsers(searcher.getId(), "antonio.friend@").stream()
                    .anyMatch(u -> u.getId().equals(savedTarget.getId())));

            // 3. Never returns the searching user themselves
            assertFalse(userRepo.searchUsers(searcher.getId(), "searcher@giostex.test").stream()
                    .anyMatch(u -> u.getId().equals(searcher.getId())));

            // 4. Open member discovery returns registered people with public-safe profile (no leaked email/birthday)
            var userController = ctx.getBean(com.stevechat.controller.UserController.class);
            var authToken = new org.springframework.security.authentication.UsernamePasswordAuthenticationToken(
                    searcher.getUsername(), null, java.util.List.of()
            );
            var discovered = userController.discoverRegisteredUsers(false, 20, authToken);
            assertTrue(discovered.stream().anyMatch(d -> d.getId().equals(savedTarget.getId())));
            var discoveredTarget = discovered.stream().filter(d -> d.getId().equals(savedTarget.getId())).findFirst().orElseThrow();
            assertNull(discoveredTarget.getEmail(), "Public discovery must keep email private");
            assertNull(discoveredTarget.getBirthDate(), "Public discovery must keep birthday private");
            assertEquals("NONE", discoveredTarget.getRelationshipStatus());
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
