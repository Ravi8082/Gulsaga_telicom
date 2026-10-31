# Copyright (c) 2026 Ravi Pal (https://github.com/Ravi8082), India. All rights reserved.
# SPDX-License-Identifier: UNLICENSED

# kotlinx.serialization keeps generated serializers for the API DTOs.
-keepclassmembers class com.vaani.crm.data.** {
    *** Companion;
}
-keepclasseswithmembers class com.vaani.crm.data.** {
    kotlinx.serialization.KSerializer serializer(...);
}
-keepattributes *Annotation*, InnerClasses
-dontwarn org.conscrypt.**
